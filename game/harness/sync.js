/**
 * P7-TIMING sync scenes (dev only) — tools/check_sync.cjs drives them headless, sim time stepped by the test (?test=1):
 *   /harness/harness.html?m=sync&test=1&q=low      → api.run(name) plays one scripted scene; api.log is the record
 * An OBSERVER independent of the game's own contact events: every animation mixer is registered (AnimationMixer.update patched) and,
 * after each tick, each action at effective weight ≥ 0.5 whose clip carries markers (manifest.markers, tools/sound_markers.mjs) is
 * tested for a marker crossed this tick — the contact's game time is interpolated inside the tick (exact, not tick-quantised). The
 * camel's pads come from its solver phase (rigU.uQPhase, the gait offsets of quadruped.js); the kneel / rise contacts from the hero
 * camel's own joints reaching the sand; the torch arm from player:swing + its procedural speed peak; mount / dismount from the seat.
 * BONES (fix stage — the marker / phase observer cannot see a marker or solver error: it reads the same markers and phase model as the game):
 * every tick, each human's ankle and toe heights above the sand (both feet) and Dhari's right foot relative to his root, every camel's
 * solver pad heights and every skinned wolf's paw heights → log.bones; tools/check_sync.cjs takes the steps, pads, the kick and the get-up's plants from them.
 * Sounds are logged by tools/check_sync.cjs (AudioBufferSourceNode.start patched before the page loads); events here (G.events.emit).
 */
import * as THREE from 'three';
import { setupArena, ARENA } from './combat.js';
import { makeRng } from '../src/core/rng.js';

export const assets = ['dhari', 'raider', 'leader', 'sword', 'rifle', 'jambiya', 'wolf', 'camel'];

const CAMEL_OFF = { walk: [0.15, 0.65, 0, 0.5], pace: [0.04, 0.54, 0, 0.5], gallop: [0.38, 0.48, 0, 0.10] }, PADS = ['LF', 'RF', 'LH', 'RH'];
const TORCH_PEAK = 0.195;          // humanoid.js SWING keys 0.12 → 0.27 (smoothstep): the arm's fastest point
const DT = 1 / 60;

export async function run(G, p) {
  const H = window.__hs, C = G.sys.combat, R = G.actors.raiders, W = G.actors.wolves, J = G.sys.juice, pl = G.actors.player, CM = G.actors.camels;
  C.installQte((await import('../src/systems/qte.js')).createQte);
  C.installRifle((await import('../src/systems/rifle.js')).createRifle);
  // every one-shot and loop file (not the music): the game's own decode at unlock
  const AM = G.assets.manifest.audio || {};
  for (const id of Object.keys(AM)) if (!/^music_/.test(id) || id === 'music_victory') await G.assets.loadAudio(id);
  setupArena(G);
  G.state.mode = 'play'; G.state.fastText = false;
  const MK = G.assets.manifest.markers || {};
  const log = { contacts: [], events: [], scenes: [], obs: [], bones: {} };
  const now = () => G.time.now;
  let restCase = '';

  // ------------------------------------------------------------------------------------------------ events
  const KEEP = /^(combat:|wolf:|player:|rifle:|raider:|shot:|survival:collapse|anim:contact|weather:gust$)/;
  const emit0 = G.events.emit.bind(G.events);
  G.events.emit = (n, e) => {
    if (KEEP.test(n)) {
      const r = { n, t: now() };
      if (e) {
        if (e.foe) r.foe = e.foe.id; if (e.kind) r.kind = e.kind; if (e.on) r.on = e.on; if (e.combo) r.combo = e.combo; if (e.in !== undefined) r.in = e.in;
        if (e.foot) r.foot = e.foot; if (e.camel) r.camel = 1; if (e.run) r.run = 1; if (e.glint) r.glint = 1; if (e.ok !== undefined) r.ok = e.ok; if (e.perfect) r.perfect = 1;
        if (e.x !== undefined) { r.x = +e.x.toFixed(2); r.z = +e.z.toFixed(2); } if (e.tx !== undefined) { r.tx = +e.tx.toFixed(2); r.tz = +e.tz.toFixed(2); }
        if (n === 'anim:contact') { r.k = e.kind; r.who = e.actor && (e.actor.root ? e.actor.root.name : e.actor.name); if (e.at !== undefined) r.at = e.at; }
      }
      if (n === 'anim:contact' && e.kind === 'breath') {
        const player = G.actors.player.pos, camera = G.camera.position;
        r.restCase = restCase;
        r.playerDistance = Math.hypot(e.x - player.x, e.z - player.z);
        r.cameraDistance = Math.hypot(e.x - camera.x, e.z - camera.z);
      }
      log.events.push(r);
    }
    return emit0(n, e);
  };

  // ------------------------------------------------------------------------------------------------ the observer
  const mixers = new Set(), up0 = THREE.AnimationMixer.prototype.update;
  THREE.AnimationMixer.prototype.update = function (dt) { mixers.add(this); return up0.call(this, dt); };
  const reset0 = THREE.AnimationAction.prototype.reset;
  THREE.AnimationAction.prototype.reset = function () { this._hsReset = true; this._hsResetT = G.time.now; return reset0.call(this); };
  const st = new WeakMap();                                     // action → { c: clip time, t: game time, w: weight }
  let lastT = 0;
  function modelOf(mx) {
    if (mx._hsModel !== undefined) return mx._hsModel;
    const names = new Set(mx._actions.map(a => a._clip.name.split(':')[0]));
    const id = names.has('trot') ? 'wolf' : names.has('kick') ? 'dhari' : names.has('shove') ? 'leader' : names.has('situp') ? 'raider' : names.has('kneel_idle') ? 'camel' : names.has('walk') ? 'npc' : null;
    return (mx._hsModel = id);
  }
  function actorName(mx) { let o = mx.getRoot(); for (let i = 0; i < 4 && o; i++) { if (o.parent === G.scene) return o.name; o = o.parent; } return mx.getRoot().name; }
  const scaleOf = name => (G.sys.juice ? G.sys.juice.scale : 1);
  const flash = G.scene.getObjectByName('muzzleFlash');
  let flashVisible = false;
  function observe() {
    if (window.__hsTick) window.__hsTick();                       // (the check's audio clock: voices end when their buffer has played)
    const t = now(), dt = t - lastT; lastT = t;
    if (dt <= 0) return;
    if (flash.visible && !flashVisible) log.contacts.push({ t, k: 'flash', who: 'dhari' });
    flashVisible = flash.visible;
    for (const mx of mixers) {
      const model = modelOf(mx); if (!model || model === 'camel') continue;
      const table = MK[model === 'npc' ? 'mani' : model]; if (!table) continue;
      // the wolf's gaits blend three or four ways (no action may reach 0.5): its paws follow the heaviest gait action
      let domW = 0; if (model === 'wolf') for (const a of mx._actions) if (WG.test(a._clip.name) && a.enabled) domW = Math.max(domW, a.getEffectiveWeight());
      for (const a of mx._actions) {
        const full = a._clip.name, part = full.includes(':') ? full.split(':')[1] : '', base0 = full.split(':')[0];
        const base = model === 'wolf' ? base0.replace(/[LU]$/, '').replace(/^cowerStand$/, '') : base0;
        if (model !== 'wolf' && part === 'U') continue;           // the lower part (or the overlay) carries the clip's time
        if (model === 'wolf' && full === 'lungeL') continue;
        const marks = table[base]; const w = a.enabled ? a.getEffectiveWeight() : 0, c = a.time, dur = a._clip.duration;
        let s = st.get(a); if (!s) { s = { c, t, w: 0 }; st.set(a, s); }
        if (a._hsReset) { a._hsReset = false; s.c = Math.max(0, c - a.timeScale * dt * scaleOf()) - 1e-4; s.pend = true; }   // (a marker at the start frame counts — held through a freeze)
        const fresh = model !== 'wolf' && a._hsResetT !== undefined && t - a._hsResetT < 0.35 && a.timeScale > 0 && a.enabled && w > 0.01;
        const heavy = model === 'wolf' && WG.test(full) ? w >= 0.3 && w >= domW - 1e-6 && s.w >= 0.3 : w >= 0.5 && s.w >= 0.5 - 1e-6;
        const act = marks && (heavy || fresh || (s.pend && a._hsResetT !== undefined && t - a._hsResetT < 0.35 && a.timeScale > 0 && a.enabled && c >= s.c));
        if (act && (c > s.c || !s.pend)) {
          let c0 = s.c, c1 = c;
          const loop = a.loop === THREE.LoopRepeat;
          if (loop && c1 < c0 && c0 - c1 > dur / 2) c1 += dur;      // wrapped
          if (c1 > c0 && c1 - c0 < 0.5) {
            for (const m of marks) for (const mt of loop ? [m.t, m.t + dur] : [m.t]) {
              if (mt > c0 && mt <= c1) {
                const tc = s.t + (t - s.t) * (mt - c0) / (c1 - c0), root = mx.getRoot(); root.getWorldPosition(_v);
                log.contacts.push({ t: tc, model, who: actorName(mx), clip: base, part, k: m.k, f: m.f || null, x: +_v.x.toFixed(2), z: +_v.z.toFixed(2) });
              }
            }
          }
        }
        if (!s.pend || (act && c > s.c) || (a._hsResetT !== undefined && t - a._hsResetT >= 0.35)) { s.c = c; s.t = t; s.pend = false; }
        s.w = w;
      }
    }
    for (const mx of mixers) {
      if (modelOf(mx) !== 'wolf') continue;
      const walk = mx._actions.find(a => a.getClip().name === 'walk');
      if (!walk) continue;
      const phase = walk.time / walk.getClip().duration, name = actorName(mx), last = wolfPhase.get(name);
      const delta = last === undefined ? 0 : (phase - last + 1.5) % 1 - 0.5;
      wolfPhase.set(name, phase);
      const poseWeight = mx._actions.filter(a => /^(coil|lunge|hit(?:_heavy)?(?:_r)?|cower)L$|^bite_legs$/.test(a.getClip().name)).reduce((weight, a) => weight + a.getEffectiveWeight(), 0);
      wolfBack.set(name, delta < -1e-5 && poseWeight <= 0.1);
    }
    // camels: pads from the solver phase, kneel / rise joints on the sand (hero bodies)
    const cams = CM && CM.all ? CM.all : [];
    for (const b of cams) {
      if (!b.rigU || !b.root.visible) continue;
      let s = st.get(b); const ph = b.rigU.uQPhase.value, g = b.gait;
      if (!s) { s = { ph, t, g, knee: {}, kk: 0 }; st.set(b, s); }
      if (g !== 'idle' && s.g !== 'idle' && CAMEL_OFF[g]) {
        let d = ph - s.ph; if (d < -0.5) d += 1;
        if (d > 0 && d < 0.5) for (let i = 0; i < 4; i++) {
          const o = b.padOff ? b.padOff[i] : CAMEL_OFF[g][i]; let l0 = ((s.ph - o) % 1 + 1) % 1, l1 = l0 + d;
          if (l1 >= 1) { const tc = s.t + (t - s.t) * (1 - l0) / d; log.contacts.push({ t: tc, model: 'camel', who: b.id || b.root.name, clip: g, k: 'pad', f: PADS[i], ridden: !!b.ridden, x: +b.pos.x.toFixed(2), z: +b.pos.z.toFixed(2) }); }
        }
      }
      // the standing re-steps (feet back under her after a stop or a turn on the spot): a pad lands when its step ends
      if (b.pads) { s.st = s.st || [-1, -1, -1, -1]; for (let i = 0; i < 4; i++) { const k = b.pads[i].step; if (s.st[i] >= 0 && k < 0 && g === 'idle') log.contacts.push({ t, model: 'camel', who: b.id || b.root.name, clip: 'idle', k: 'pad', f: PADS[i], ridden: !!b.ridden, x: +b.pos.x.toFixed(2), z: +b.pos.z.toFixed(2) }); s.st[i] = k; } }
      // Observe the rendered seat, independently of the solver's contact announcements.
      const seat = b.saddle.rotation.z;
      const moved = Math.hypot(b.pos.x - s.x, b.pos.z - s.z);
      const dir = b.ridden && g !== 'idle' && moved > 0.25 * dt && moved < 3 ? Math.sign(seat - s.seat) : 0;
      if (dir > 0 && s.seatDir < 0) log.contacts.push({ t, who: b.id, k: 'seatTurn' });
      s.seat = seat; s.seatDir = dir; s.x = b.pos.x; s.z = b.pos.z;
      s.ph = ph; s.t = t; s.g = g;
      if (b.skin) {                                               // the hero: its knee / stifle / hock heights while she kneels or rises (traced)
        const kk = b.kneelK, T = G.world.terrain, moving = Math.abs(kk - s.kk) > 1e-5 || (kk > 0 && kk < 1);
        if (moving) s.tail = 0.6; else if (s.tail > 0) s.tail -= dt;           // (traced 0.6 s on: the body settles after the timeline)
        if (moving || s.tail > 0) for (const [bone, k] of [['l_front_cannon', 'knee'], ['l_hind_lower', 'stifle'], ['l_hind_cannon', 'hock']]) {
          const bn = b.skin.skeleton.getBoneByName(bone); if (!bn) continue;
          bn.getWorldPosition(_v); log.obs.push({ t, who: b.id, k, h: +(_v.y - T.heightAt(_v.x, _v.z)).toFixed(4), kk: +kk.toFixed(4) });
        }
        s.trace = moving; s.kk = kk;
      }
    }
    // the bones (see the header): humans [t, clip, la, lt, ra, rt (, rfx, rfy, rfz)], camels [t, ridden, h LF, RF, LH, RH]
    const T = G.world.terrain, hum = [['dhari', pl.actor]]; for (const F of R.all || []) if (F.actor) hum.push([F.id, F.actor]);
    for (const [key, a] of hum) {
      if (!a || !a.root || !a.root.visible) continue;
      let B = boneOf.get(a); if (!B) { B = {}; a.root.traverse(o => { if (o.isBone && FEET.includes(o.name)) B[o.name] = o; }); boneOf.set(a, B); }
      if (!B.RightToeBase) continue;
      const row = [+t.toFixed(4), a.clip || ''];
      for (const n of FEET) { B[n].getWorldPosition(_v); row.push(+(_v.y - T.heightAt(_v.x, _v.z)).toFixed(4)); }
      if (key === 'dhari') { B.RightFoot.getWorldPosition(_v); a.root.getWorldPosition(_w); row.push(+(_v.x - _w.x).toFixed(4), +(_v.y - _w.y).toFixed(4), +(_v.z - _w.z).toFixed(4)); }
      (log.bones[key] ||= []).push(row);
    }
    for (const b of cams) if (b.pads && b.root.visible) (log.bones['camel:' + (b.id || b.root.name)] ||= []).push([+t.toFixed(4), b.ridden ? 1 : 0, ...b.pads.map(q => +(q.y - T.heightAt(q.x, q.z)).toFixed(4)), b.gait || '']);
    // the skinned wolves' paws (LF RF LH RH heights above the sand): [t, 0, h…]
    if (!(tick++ % 30)) { wolfSk.length = 0; G.scene.traverse(o => { if (o.isSkinnedMesh && o.skeleton && o.skeleton.getBoneByName('l_front_foot_end') && !o.skeleton.getBoneByName('saddle')) wolfSk.push(o); }); }
    for (const o of wolfSk) {
      let vis = true; for (let q = o; q; q = q.parent) if (!q.visible) vis = false; if (!vis) continue;
      let r = o; while (r.parent && r.parent !== G.scene) r = r.parent;
      const row = [+t.toFixed(4), 0]; for (const n of PAWS) { o.skeleton.getBoneByName(n).getWorldPosition(_v); row.push(+(_v.y - T.heightAt(_v.x, _v.z)).toFixed(4)); }
      // Backward clip playback lands at the opposite end of a stance. Count actual
      // descending sole contacts independently from the game's reduced set of vertices.
      let probe = pawSurfaces.get(o);
      if (!probe) {
        const { skinIndex, skinWeight } = o.geometry.attributes;
        const indices = PAWS.map(n => o.skeleton.bones.indexOf(o.skeleton.getBoneByName(n)));
        const soles = indices.map(() => []);
        for (let v = 0; v < skinIndex.count; v++) {
          const foot = indices.indexOf(skinIndex.getX(v));
          if (foot >= 0 && skinWeight.getX(v) > 0.999) soles[foot].push(v);
        }
        probe = { soles, raised: [false, false, false, false] }; pawSurfaces.set(o, probe);
      }
      if (wolfBack.get(r.name)) {
        r.updateMatrixWorld(true);
        for (let k = 0; k < 4; k++) {
          let height = Infinity;
          for (const i of probe.soles[k]) {
            o.localToWorld(o.getVertexPosition(i, _v));
            height = Math.min(height, _v.y - T.heightAt(_v.x, _v.z));
          }
          if (height > 0.032 * r.scale.x) probe.raised[k] = true;
          else if (probe.raised[k] && height <= 0.015 * r.scale.x) {
            probe.raised[k] = false;
            log.contacts.push({ t, model: 'wolf', who: r.name, clip: 'reverseSole', k: 'pad', f: PADS[k] });
          }
        }
      } else probe.raised.fill(false);
      (log.bones['wolf:' + (r.name || 'wolf')] ||= []).push(row);
    }
    // mount / dismount: Dhari reaches the saddle (sitOn at the end of the hop) · his feet land (mounted cleared at the end of the hop)
    // (the hop's last frame is the tick before the seat / the mount flag changes: the code that follows the hop runs after that tick)
    const a = pl.actor; if (a) {
      let s = st.get(pl); if (!s) { s = { seated: a.seated, mounted: !!pl.mounted }; st.set(pl, s); }
      if (a.seated && !s.seated) log.contacts.push({ t: t - dt, model: 'dhari', who: 'dhari', k: 'mount' });
      if (!pl.mounted && s.mounted) log.contacts.push({ t: t - dt, model: 'dhari', who: 'dhari', k: 'land' });
      s.seated = a.seated; s.mounted = !!pl.mounted;
    }
  }
  const _v = new THREE.Vector3(), _w = new THREE.Vector3(), boneOf = new WeakMap(), FEET = ['LeftFoot', 'LeftToeBase', 'RightFoot', 'RightToeBase'];
  const wolfPhase = new Map(), wolfBack = new Map(), pawSurfaces = new WeakMap();
  const WG = /^(walk|trot|run|stalk)[LU]?$/;
  const PAWS = ['l_front_foot_end', 'r_front_foot_end', 'l_hind_foot_end', 'r_hind_foot_end'], wolfSk = []; let tick = 0;
  G.loop.add({ update: observe }, 1000);
  G.events.on('player:swing', () => log.contacts.push({ t: now() + TORCH_PEAK, model: 'dhari', who: 'dhari', clip: 'torch', k: 'torch' }));

  // ------------------------------------------------------------------------------------------------ helpers
  let tk = 0;
  const wall = ms => new Promise(r => setTimeout(r, ms));
  async function step(n = 1) { for (let i = 0; i < n; i++) { G.loop.render = false; G.loop.tick(DT); for (let k = 0; k < 10; k++) await null; if (++tk % 300 === 0) await wall(0); } G.loop.render = true; }
  const idle = () => G.input.feed({ move: { x: 0, y: 0 }, hold: [] });
  const on = (n, f) => G.events.on(n, f);
  async function fresh({ juice = true, item = 'sword' } = {}) {
    if (C.active) C.active.end();
    C.onBeatEnd(); W.clear(); R.clear();
    if (pl.mounted) { pl.onLevelUnload(); }
    G.state.fastText = false; J.enabled = juice; J.reset(); G.state.flags = G.state.flags || {}; G.state.flags.jambiya = false;
    pl.setScripted(false); pl.teleport(0, 4, Math.PI); pl.equip(item); G.actors.cam.yaw = Math.PI; G.actors.cam.snap();
    idle(); await step(30);
  }
  const spawn = (id, o) => R.spawn(id, { model: 'raider', weapon: 'sword', style: 'basic', ...o });
  /** the view on the leaping wolf (the swing auto-aims only within ±60° of it: ch1 soft-locks the view on its wolf) */
  function aimCam() { const w = W.next; if (w && w.pos) { G.actors.cam.yaw = Math.atan2(w.pos.x - pl.pos.x, w.pos.z - pl.pos.z); } }
  async function until(fn, max = 60 * 20, each) { let n = 0; while (!fn() && n++ < max) { if (each) each(); await step(1); } return n < max; }

  /** a fencer bot (accept_combat's): guards 0.1 s before each impact (a parry) or, per plan, takes it / blocks early / dodges */
  function bot(plan) {
    let i = 0, lastTap = -9, counterUntil = -9; const plans = [];
    const offs = [on('combat:telegraph', e => { const k = plan[i++ % plan.length], impact = C.clock + e.in; plans.push({ k, impact, kind: e.kind }); }),
      on('combat:parry', () => { counterUntil = C.clock + C.TIMING.counter - 0.1; })];
    return {
      tick() {
        const t = C.clock; let guard = false, dodge = null; const press = [];
        for (let j = plans.length - 1; j >= 0; j--) {
          const q = plans[j], dd = q.impact - t;
          if (q.k === 'parry' && dd <= 0.1 && dd > -0.25) guard = true;
          if (q.k === 'block' && dd <= 0.45 && dd > -0.3) guard = true;
          if (q.k === 'dodge' && dd <= 0.1) { dodge = { x: 1, y: 0 }; plans.splice(j, 1); continue; }
          if (dd < -0.4) plans.splice(j, 1);
        }
        if (!guard && t < counterUntil && t - lastTap > 0.3) { press.push('strike'); lastTap = t; counterUntil = -9; }
        G.input.feed({ move: { x: 0, y: 0 }, hold: guard ? ['guard'] : [], press, dodge: dodge || undefined });
      },
      off() { offs.forEach(o => o()); idle(); },
    };
  }

  // ------------------------------------------------------------------------------------------------ the scenes
  const S = {
    async walk() { await fresh({ item: null }); pl.teleport(0, 12, Math.PI); G.actors.cam.yaw = Math.PI; G.actors.cam.snap(); await step(10);
      for (let i = 0; i < 60 * 7; i++) { G.input.feed({ move: { x: 0, y: 0.7 }, hold: [] }); await step(1); } idle(); await step(40); },
    async run() { await fresh({ item: null }); pl.teleport(0, 14, Math.PI); G.actors.cam.yaw = Math.PI; G.actors.cam.snap(); await step(10);
      for (let i = 0; i < 60 * 4; i++) { G.input.feed({ move: { x: 0, y: 1 }, hold: [] }); await step(1); } idle(); await step(40); },
    async npc() {
      await fresh({ item: null }); pl.teleport(0, 6, Math.PI); G.actors.cam.snap();
      const F = spawn('walker', { x: -8, z: 0, yaw: Math.PI / 2, weapon: null });
      await step(20); const p1 = F.goTo(8, 0, { speed: 1.4 }); let done = false; p1.then(() => { done = true; }, () => {}); await until(() => done, 60 * 14);
      done = false; F.goTo(-8, 0, { speed: 4.2 }).then(() => { done = true; }, () => {}); await until(() => done, 60 * 8); await step(30); R.remove('walker');
    },
    async strikes() {
      await fresh();
      const F = spawn('r1', { x: 0, z: 2.2, yaw: 0 }); F.guard = () => false;
      const f = C.start({ id: 'sync', foes: [F], arena: ARENA }); f.nextAttack = 1e9; await step(30);
      const tap = async () => { G.input.feed({ hold: [], press: ['strike'] }); await step(1); };
      for (let r = 0; r < 4 && !F.out; r++) { for (let k = 0; k < 3; k++) { await tap(); await step(14); } await step(50); }
      await step(60 * 3.2); idle();                                        // the fall, the sit-up, the yield (the blade laid down)
    },
    async defend() {
      await fresh();
      const F = spawn('r2', { x: 0, z: 1.9, yaw: 0 }); F.guard = () => false;
      const f = C.start({ id: 'sync', foes: [F], arena: ARENA }); f.nextAttack = 0.5;
      const b = bot(['take', 'block', 'parry', 'dodge', 'parry', 'take', 'block', 'dodge']);
      await until(() => false, 60 * 22, () => { if (C.player.poise < 60) C.player.poise = 100; f.nextAttack = Math.min(f.nextAttack, C.clock + 1.4); b.tick(); });
      b.off(); f.end(); await step(20);
    },
    async knockfight() {
      await fresh();
      const F = spawn('r3', { x: 0, z: 1.9, yaw: 0 }); F.guard = () => false;
      const f = C.start({ id: 'sync', foes: [F], arena: ARENA }); f.nextAttack = 0.5;
      await until(() => C.player.state === 'down', 60 * 8, () => { C.player.poise = Math.min(C.player.poise, 20); idle(); });
      await until(() => C.player.state === 'ready', 60 * 5, idle); await step(30); f.end(); await step(20);
    },
    async leader() {
      await fresh();
      const F = spawn('leader', { model: 'leader', x: 0, z: -2, yaw: 0, style: 'leader' });
      const f = C.start({ id: 'sync', foes: [F], arena: ARENA }); f.nextAttack = 0.6;
      const b = bot(['parry', 'block', 'parry', 'take']); let charged = 0;
      await until(() => false, 60 * 20, () => {
        if (C.player.poise < 60) C.player.poise = 100;
        if (charged < 2 && !f.attackers.length && C.clock > f.nextAttack - 0.05 && F.state === 'circle') { if (F.attack('charge')) { f.attackers.push(F); charged++; } }
        b.tick();
      });
      b.off(); f.end(); await step(20);
    },
    async knock() { await fresh({ item: null }); pl.knockdown(2.5); await step(60 * 3.4); },
    async collapse() { await fresh({ item: null }); G.events.emit('survival:collapse', {}); await step(60 * 3); pl.onBeatEnd(); },
    async wolfduel() {
      await fresh({ item: 'staff', juice: true }); pl.equip('staff');
      if (W.prepare) await W.prepare();
      let res = null; const plan = ['swing', 'none', 'none', 'swing', 'swing', 'swing'], swings = []; let li = 0, glintT = -1, tapped = false, qn = 0;
      const o1 = on('wolf:lunge', () => { const k = plan[li++] || 'swing'; if (k === 'swing') swings.push(now() + 0.3); });
      const o2 = on('combat:qte', e => { if (e.glint) { qn++; glintT = qn <= 2 ? -1 : now(); tapped = false; } });
      W.duel({ wolf: { x: 0, z: -3 }, swings: 2, feints: 0.3, grapple: 'kick' }).then(r => { res = r; }, () => { res = 'abort'; });
      await until(() => res, 60 * 40, () => {
        const t = now(), press = [];
        if (swings.length && t >= swings[0]) { swings.shift(); aimCam(); pl.swing(); }
        if (glintT > 0 && !tapped && t >= glintT + 0.12) { press.push('strike'); tapped = true; }
        G.input.feed({ move: { x: 0, y: 0 }, hold: [], press });
      });
      o1(); o2(); idle(); await step(60);
    },
    async wave() {
      await fresh({ item: 'torch' }); pl.equip('torch'); G.state.flags.jambiya = true;
      if (W.prepare) await W.prepare({ pack: true });
      W.spawnPack({ cx: 0, cz: 4, radius: 9, arc: { centerYaw: Math.PI, width: 200 } });
      let res = null, li = 0, glintT = -1, tapped = false; const swings = [], plan = ['early', 'swing', 'none', 'swing'];
      const o1 = on('wolf:telegraph', e => { if (e.feint) return; const k = plan[li++] || 'swing'; if (k === 'early') swings.push(now() + 0.15); else if (k === 'swing') swings.push(now() + e.in + 0.35); });
      const o2 = on('combat:qte', e => { if (e.glint) { glintT = now(); tapped = false; } });
      W.wave({ target: pl, lunges: 4, gap: 2.2, feints: 0, grapple: 'jambiya' }).then(r => { res = r; }, () => { res = 'abort'; });
      await until(() => res, 60 * 40, () => {
        const t = now(), press = [];
        if (swings.length && t >= swings[0]) { swings.shift(); aimCam(); pl.swing(); }
        if (glintT > 0 && !tapped && t >= glintT + 0.12) { press.push('strike'); tapped = true; }
        G.input.feed({ move: { x: 0, y: 0 }, hold: [], press });
      });
      o1(); o2(); idle(); await step(60); G.state.flags.jambiya = false;
    },
    async ride() {
      await fresh({ item: null });
      if (CM.heroes) await CM.heroes(['wadha']);
      const c = CM.spawn('wadha', { x: 3, z: 0, yaw: Math.PI });
      await step(30);
      let done = false; pl.mount(c).then(() => { done = true; }, () => { done = true; });
      await until(() => done, 60 * 12, idle);
      const drive = async (secs, move, hold) => { for (let i = 0; i < 60 * secs; i++) { G.input.feed({ move, hold }); await step(1); } };
      await drive(5, { x: 0, y: 0.7 }, []);                                 // walk
      await drive(4, { x: 0, y: 1 }, ['run']);                              // pace
      await drive(4.5, { x: 0, y: 1 }, ['run']);                            // the gallop after 1.2 s held
      await drive(3, { x: 0, y: -1 }, []);                                  // brake
      idle(); await step(30);
      done = false; pl.dismount().then(() => { done = true; }, () => { done = true; });
      await until(() => done, 60 * 10, idle); await step(30);
      CM.remove('wadha');
    },
    async camelRest() {
      await fresh({ item: null });
      await CM.heroes(['wadha']);
      const camel = CM.spawn('wadha', { x: 2, z: 0, yaw: Math.PI });
      restCase = 'standing';
      await step(60 * 8);
      // A settled head-down idle still breathes. Isolate the near and far parts from random head gestures.
      restCase = 'held';
      camel.driven = true;
      camel.pose('lowerHead', { duration: 0.5 });
      await step(60 * 12);
      restCase = 'far';
      camel.place(38, 0);
      await step(60 * 12);
      restCase = '';
      CM.remove('wadha');
    },
    async camel() {
      await fresh({ item: null }); pl.teleport(0, 10, Math.PI); G.actors.cam.snap();
      const c = CM.spawn('free_camel', { x: -10, z: 4, yaw: Math.PI / 2 }); await step(20);
      let done = false; c.goTo(10, 4, { speed: 2.4, stop: 0.5 }).then(() => { done = true; }, () => {}); await until(() => done, 60 * 14); await step(20); CM.remove('free_camel');
    },
    async bellow() {
      await fresh({ item: null });
      if (CM.heroes) await CM.heroes(['bellow_camel']);
      const c = CM.spawn('bellow_camel', { x: 2, z: 0, yaw: Math.PI }); await step(30);
      G.audio.sfx('sfx_camel', { at: c.pos, volume: 0.9 }); await step(60 * 3); CM.remove('bellow_camel');
    },
    async rifle() {
      await fresh({ item: null }); pl.teleport(0, 4, Math.PI); G.actors.cam.yaw = Math.PI; G.actors.cam.snap();
      const rock = { x: 0, y: G.world.terrain.heightAt(0, -30) + 1.2, z: -30 };
      let res = null; C.rifle({ target: rock, tolerance: 8, steady: 0.6 }).then(r => { res = r; }, () => { res = 'abort'; });
      let n = 0; await until(() => res, 60 * 14, () => { n++; G.input.feed({ move: { x: 0, y: 0 }, hold: n > 60 && n < 200 ? ['interact'] : [] }); });
      await step(60 * 4); idle();
    },
    async raidershot() {
      await fresh({ item: null });
      const F = spawn('shooter', { x: 0, z: -26, yaw: 0, weapon: 'rifle' }); await step(20);
      F.aimAt(pl.actor); await step(60); F.fire(pl.pos); await step(60); R.remove('shooter');
    },
  };

  return {
    log,
    scenes: Object.keys(S),
    async run(name) {
      const t0 = now(); log.scenes.push({ name, t0, t1: null });
      G.vrng = makeRng('sync:' + name + (p && p.seed ? ':' + p.seed : ''));   // (P8 fix stage: each scene's cosmetic randomness from its own name — a change in one scene's sounds no longer shifts the next scene's camel phase: A9 was RNG-dependent; P9: ?seed= picks another stream, to run over several)
      try { await S[name](); } catch (e) { log.scenes[log.scenes.length - 1].error = String(e && e.stack || e).slice(0, 300); }
      log.scenes[log.scenes.length - 1].t1 = now();
      return log.scenes[log.scenes.length - 1];
    },
  };
}
