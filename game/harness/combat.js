/**
 * Combat arena (p2_combat) — playable by hand (keyboard + touch) and by script:
 *   /harness/harness.html?m=combat&foes=1..3&leader=1&weapon=sword|staff|brand|jambiya&wolves=1|duel&rifle=1&help=0..2&tutorial=1
 *   foes     raiders around Dhari (default 2) · leader=1 adds the raid leader (alone when foes=0: the duel)
 *   weapon   what Dhari holds (sword default) · help  the help level of this fight id ('arena')
 *   wolves   1 = a wolf pack attacks Dhari in waves (feints, grapple) · duel = the lone wolf of ch1 (staff)
 *   rifle    1 = the matchlock warning shot at a rock 34 m away (hold the context button, aim, release)
 *   tutorial 1 = the first-fight prompts · loop=0 = do not restart after a fight ends · pose=1 = the stage only (contact sheets)
 * A flat sand arena at dawn (r 14 m) ringed by rocks. A fight that ends restarts after 3 s (won → the same, defeat → help + 1).
 * Returns the api: { start(o), foes, fight, last, restart() } for probes; `setupArena(G)` is shared with harness/accept_combat.js.
 */
export const assets = ['dhari', 'raider', 'leader', 'sword', 'rifle', 'jambiya', 'wolf', 'a:music_battle', 'a:music_victory', 'a:sfx_swing', 'a:sfx_swing_heavy',
  'a:sfx_clash', 'a:sfx_block', 'a:sfx_effort_raider', 'a:sfx_hurt_raider', 'a:sfx_hit_body', 'a:sfx_bodyfall', 'a:sfx_musket', 'a:sfx_reload', 'a:sfx_heartbeat', 'a:sfx_wolf_close', 'a:sfx_whiz',
  'a:sfx_snarl', 'a:sfx_howl', 'a:sfx_torch', 'a:sfx_warcry'];

export const ARENA = { cx: 0, cz: 0, r: 14 };

/** flat dawn arena, rocks at the rim; idempotent */
export function setupArena(G, { preset = 'dawn' } = {}) {
  const T = G.world.terrain;
  T.build({ seed: 7, duneAmp: 1.2, duneScale: 70, flats: [{ x: 0, z: 0, r: 26, fall: 18 }] });
  G.world.sky.setPreset(preset, { duration: 0 });
  if (G.world.weather && G.world.weather.setWind) G.world.weather.setWind(80, 0.2);
  const P = G.world.props;
  if (P.clear) P.clear();
  for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2 + 0.4; if (P.rockOutcrop) P.rockOutcrop(Math.sin(a) * 21, Math.cos(a) * 21, { r: 2.2 + (i % 3), h: 1.6 + (i % 2), seed: 11 + i }); }
  if (P.scatter) { P.scatter('shrub', { count: 26, x: 0, z: 0, r: 30, seed: 4, avoid: [{ x: 0, z: 0, r: 15 }] }); P.scatter('pebble', { count: 60, x: 0, z: 0, r: 18, seed: 5, avoid: [] }); }
  return ARENA;
}

const RTINTS = [null, 0xb4c0ff, 0xf0d0b0];                 // the raider in three looks: as made · indigo · brown (hue-only tints: a darker hex blacked the litham out)

export async function run(G, p) {
  G.sys.combat.installQte((await import('../src/systems/qte.js')).createQte);   // p6_motion: the QTE is installed by its users
  setupArena(G);
  G.state.mode = 'play'; G.state.fastText = false;               // a real-time playground (tests step it with fastText off)
  const pl = G.actors.player, C = G.sys.combat, R = G.actors.raiders, W = G.actors.wolves;
  pl.spawn(0, 4, Math.PI); G.actors.cam.snap();
  if (G.ui.hud && G.ui.hud.show) G.ui.hud.show({ eye: false, water: false, strip: false });
  const api = { fight: null, last: null, foes: [], runs: 0, mode: 'melee' };
  const help = +(p.help || 0); if (help) C.setHelp('arena', help);
  const nFoes = p.foes === undefined ? (p.leader ? 0 : 2) : +p.foes, leader = !!+(p.leader || 0), weapon = p.weapon || 'sword';
  const loop = p.loop !== '0';

  function spawnFoes() {
    R.clear(); api.foes.length = 0;
    for (let i = 0; i < nFoes; i++) {
      const a = Math.PI + (i - (nFoes - 1) / 2) * 0.9;
      api.foes.push(R.spawn('r' + i, { model: 'raider', x: Math.sin(a) * 7, z: 4 + Math.cos(a) * 7, yaw: a + Math.PI, tint: RTINTS[i % 3], weapon: 'sword', style: i === 2 ? 'feinter' : 'basic' }));
    }
    if (leader) api.foes.push(R.spawn('leader', { model: 'leader', x: 0, z: -5, yaw: 0, weapon: 'sword', style: 'leader' }));
  }
  /** one fight (the api for scripts): o overrides the start options */
  api.start = (o = {}) => {
    spawnFoes();
    pl.teleport(0, 4, Math.PI); pl.setScripted(false); G.actors.cam.snap();
    const f = api.fight = C.start({ id: 'arena', foes: api.foes, weapon, arena: ARENA, tutorial: !!+(p.tutorial || 0), ...o });
    api.runs++;
    f.done.then(res => {
      api.last = res;
      if (G.ui.hud && G.ui.hud.toast) G.ui.hud.toast(res.result === 'won' ? '✓' : res.result === 'defeat' ? '✗' : '·', 2.5);
      if (loop && res.result !== 'ended') G.scope.sleep(3).then(() => { if (api.mode === 'melee') api.start(o); }, () => {});
    }, () => {});
    return f;
  };
  api.restart = () => { if (api.fight && api.fight.state === 'fighting') api.fight.end(); return api.start(); };

  if (p.pose) { api.mode = 'pose'; return api; }
  if (p.rifle) {
    api.mode = 'rifle';
    const rock = { x: 6, y: G.world.terrain.heightAt(6, -30) + 1.2, z: -30 };
    if (G.world.props.rockOutcrop) G.world.props.rockOutcrop(6, -31.5, { r: 1.6, h: 2.0, seed: 3 });
    api.target = rock;
    pl.teleport(0, 4, Math.PI); G.actors.cam.yaw = Math.PI; G.actors.cam.snap();
    api.shots = [];
    const shoot = async () => {
      for (;;) {
        C.installRifle((await import('../src/systems/rifle.js')).createRifle);   // p6_motion: the matchlock is installed by its user
        const r = await C.rifle({ target: rock, tolerance: 4, steady: 1.2 });
        api.shots.push(r); if (G.ui.hud && G.ui.hud.toast) G.ui.hud.toast(r === 'hit' ? '✓' : '✗', 2);
        if (!loop) return;
      }
    };
    api.shooting = shoot().catch(() => {});
  } else if (p.wolves) {
    api.mode = 'wolves';
    const duel = p.wolves === 'duel';
    pl.equip(weapon === 'sword' ? (duel ? 'staff' : 'torch') : weapon === 'brand' ? 'torch' : weapon, { lit: true });
    const go = async () => {
      for (;;) {
        if (duel) { api.last = await W.duel({ wolf: { x: 0, z: -3 }, swings: 2, feints: 0.4 }); }
        else {
          W.spawnPack({ cx: 0, cz: 4, radius: 9, arc: { centerYaw: Math.PI, width: 200 } });
          api.last = await W.wave({ target: pl, lunges: 5, gap: 2.4, feints: 0.35, grapple: weapon === 'jambiya' ? 'jambiya' : 'kick' });
        }
        if (G.ui.hud && G.ui.hud.toast) G.ui.hud.toast(JSON.stringify(api.last), 3);
        if (!loop) return;
        await G.scope.sleep(3);
      }
    };
    api.wolfRun = go().catch(e => { if (!(e && e.name === 'BeatAbort')) console.error(e); });
  } else api.start();
  return api;
}
