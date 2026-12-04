/**
 * PF-06 budget gate — in-page part (p4_base). Driven by tools/gate_budget.cjs, one worst moment per page:
 *   /harness-gate/harness.html?m=gate_budget&q=medium      (NO test=1: the chapter loads with the real RAF loop and the director's
 *   compileAsync warm-up, as in the game) → await __harness.api.moment({ ch, beat, wave, sec, every, breaks })
 * After loading, the RAF loop is stopped and the moment is played at a fixed dt = 1/60 s, one tick per macrotask (beat scripts
 * and asset promises run between ticks), by the project's human-like driver (dialogue taps, walks to the objective) and the beat's
 * own bot (fights, aims). A frame is drawn every `every` ticks — and on every beat/mode change — at pixel ratio 0.1: draw calls,
 * triangles and culling do not depend on the pixel count, the software rasteriser just has less to fill.
 * Per drawn frame: renderer.info draw calls + triangles, skinned meshes actually drawn (SkinnedMesh.onBeforeRender, unique per
 * frame), live programs, live GPU texture bytes (window.__gateTex: WebGL hooks the runner installs at page start; uploads minus
 * deletes, so it is what the chapter holds resident). The maxima come back with the tick / beat / mode where they happened.
 * breaks: ['calls','tris','skinned','tex'] → T30: after the normal load, one short phase per kind with a deliberate overload in
 * front of the camera (130 extra meshes · a 264k-triangle sphere · 13 one-triangle skinned meshes · 80 MiB of textures); the gate
 * must fail exactly that limit in that phase.
 * S1-WORLD item 7: world({ sec, every }) → the same maxima for the world entry's region (systems/world.js on this page, as world-main.js
 * installs it): L1 free play at the arrival night, the family at the fire, the guest mounts his camel and rides from the camp over the
 * ridge to the gravel flat, the ridge wolves (ch3's pack ringed on the ridge + one full hero wolf on its crest), then a full look round.
 */
import * as THREE from 'three';
import { installWorld } from '../src/systems/world.js';
import { startStray } from '../src/systems/world-progress.js';
import { FLAG_DEFAULTS } from '../src/systems/director.js';
import { LEVELS } from '../src/chapters/levels.js';
import { animalModule, createQuadruped } from '../src/actors/quadruped.js';

export const assets = [];
const DT = 1 / 60;
const macro = () => new Promise(r => setTimeout(r, 0));

export async function run(G) {
  const H = window.__hs;
  // ---- skinned meshes drawn per frame
  const drawn = new Set(), proto = THREE.SkinnedMesh.prototype, prevOBR = proto.onBeforeRender;
  proto.onBeforeRender = function (...a) { drawn.add(this); return prevOBR.apply(this, a); };
  const oRender = G.renderer.render.bind(G.renderer); let skinned = 0;
  G.renderer.render = (s, c) => { drawn.clear(); oRender(s, c); skinned = drawn.size; };
  const texMB = () => (window.__gateTex ? window.__gateTex.live / 1048576 : NaN);

  // ---- the human-like driver (tools/perf/cpu.cjs, from .cache/playtest/driver.cjs style "player": dialogue tap every 0.6 s)
  function driver() {
    const bot = H.bot, { sin, cos, hypot } = Math; const S = { skipT: 0, unstick: 0, side: 1, lastP: null, blockT: 0 };
    return { update(dt) {
      const mode = G.state.mode, pl = G.actors.player, o = G.sys.objectives.current;
      if (mode !== 'play') { S.skipT += dt; const tap = mode === 'dialogue' && S.skipT > 0.6; if (tap) S.skipT = 0; G.input.feed({ move: { x: 0, y: 0 }, hold: [], press: tap ? ['skip'] : [] }); return; }
      const req = G.sys.steady.activeRequest, v = G.sys.interact.verb, CU = G.sys.combat && G.sys.combat.ui; let far = false;
      if (o && o.at && !req && !(G.sys.combat && G.sys.combat.active) && !(CU && CU.mode)) {
        const at = typeof o.at === 'function' ? o.at() : o.at, q = at && (at.position || at);
        if (q && q.x !== undefined) {
          const atGoal = v && v.kind === 'use' && v.at && hypot(v.at.x - q.x, v.at.z - q.z) < 1.5; const d = hypot(q.x - pl.pos.x, q.z - pl.pos.z);
          if (d > 2.4 && !(v && v.progress > 0) && !atGoal) {
            far = true;
            if (S.unstick > 0) { S.unstick -= dt; const cy = G.actors.cam.yaw || 0, a = Math.atan2(q.x - pl.pos.x, q.z - pl.pos.z) + S.side * 1.25 - cy; G.input.feed({ move: { x: -sin(a), y: cos(a) }, hold: [] }); }
            else if (pl.mounted) { let a = Math.atan2(q.x - pl.pos.x, q.z - pl.pos.z) - pl.yaw; a = Math.atan2(Math.sin(a), Math.cos(a)); G.input.feed({ move: { x: Math.max(-1, Math.min(1, -a * 2.2)), y: Math.abs(a) < 1.6 ? (d > 6 ? 1 : 0.6) : 0.3 }, hold: [] }); }
            else bot.steer(q, d > 6 ? 1 : 0.6);
          }
        }
      }
      if (!far) bot.tick(dt);
      const p = [pl.pos.x, pl.pos.z];
      if (S.lastP) {
        const moved = hypot(p[0] - S.lastP[0], p[1] - S.lastP[1]), pushing = (G.input.moveMag || 0) > 0.45;
        if (pushing && moved < 0.002 && pl.mode !== 'scripted' && G.state.mode === 'play' && !(G.sys.combat && G.sys.combat.active)) { S.blockT += dt; if (S.blockT > 1.5 && !(S.unstick > 0)) { S.unstick = 1.4; S.side = -S.side; S.blockT = 0; } } else S.blockT = 0;
      }
      S.lastP = p;
    } };
  }

  // ---- deliberate overloads (T30), each a group on the camera, hidden until its phase
  function makeBreaks() {
    const B = {}, cam = G.camera, mat = new THREE.MeshBasicMaterial({ color: 0xff00ff });
    const grp = k => { const g = new THREE.Group(); g.name = 'gate-break-' + k; g.visible = false; g.position.set(0, 0, -3); cam.add(g); B[k] = g; return g; };
    const box = new THREE.BoxGeometry(0.01, 0.01, 0.01);
    { const g = grp('calls'); for (let i = 0; i < 130; i++) { const m = new THREE.Mesh(box, mat); m.position.set((i % 13) * 0.02 - 0.12, Math.floor(i / 13) * 0.02 - 0.1, 0); g.add(m); } }
    { const g = grp('tris'); g.add(new THREE.Mesh(new THREE.SphereGeometry(0.2, 400, 331), mat)); }   // 2·400·330 = 264,000 triangles
    { const g = grp('skinned'); for (let i = 0; i < 13; i++) {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.01, 0, 0, 0, 0.01, 0], 3));
      geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 4)); geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
      const bone = new THREE.Bone(), sm = new THREE.SkinnedMesh(geo, mat); sm.add(bone); sm.bind(new THREE.Skeleton([bone])); sm.frustumCulled = false; sm.position.set(i * 0.02 - 0.12, 0, 0); g.add(sm); } }
    { const g = grp('tex'); B.texList = []; for (let i = 0; i < 5; i++) {
      const t = new THREE.DataTexture(new Uint8Array(2048 * 2048 * 4), 2048, 2048); t.needsUpdate = true; B.texList.push(t);   // 16 MiB each, no mips
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.02, 0.02), new THREE.MeshBasicMaterial({ map: t })); m.position.set(i * 0.03 - 0.06, 0, 0); g.add(m); } }
    return B;
  }

  /** play `ticks` ticks; returns the maxima over the drawn frames */
  async function play(ticks, every) {
    const max = { calls: { v: 0 }, tris: { v: 0 }, skinned: { v: 0 }, texMB: { v: 0 }, programs: { v: 0 } }; const beats = new Set(); let drawnN = 0, lastKey = '';
    for (let i = 0; i < ticks; i++) {
      const key = G.state.beat + '|' + G.state.mode, draw = i % every === 0 || key !== lastKey || i === ticks - 1; lastKey = key;
      G.loop.render = draw; G.loop.tick(DT); G.loop.render = true;
      beats.add(G.state.beat);
      if (draw) {
        drawnN++; const inf = G.renderer.info.render, at = { tick: i, beat: G.state.beat, mode: G.state.mode };
        const s = { calls: inf.calls, tris: inf.triangles, skinned, texMB: texMB(), programs: G.renderer.info.programs.length };
        for (const k in s) if (s[k] > max[k].v) max[k] = { v: k === 'texMB' ? +s[k].toFixed(1) : s[k], ...at };
      }
      if (G.state.mode === 'end') break;
      await macro();
    }
    return { max, drawn: drawnN, beats: [...beats] };
  }

  async function moment({ ch, beat = null, wave = 0, sec = 25, every = 1, breaks = null }) {
    const t0 = performance.now();
    const ov = G.loop.systems.findIndex(s => s.sys === (G.dev && G.dev.overlay)); if (ov >= 0) G.loop.systems.splice(ov, 1);
    document.querySelectorAll('body > pre').forEach(e => e.remove());
    G.state.fastText = false; G.state.autoPlay = true; G.state.autoChoice = { c2_ration: 'child', c4_stranger: true, 'c5_words.r1': 'a', 'c5_words.r2': 'a' };
    if (wave) G.state.raidWave = wave; G.state.raidBot = 'fencer';
    G.loop.add(driver(), 1);
    G.sys.director.startChapter(ch, beat);
    const deadline = performance.now() + 600000;
    while (!(G.state.mode !== 'loading' && G.state.mode !== 'boot' && G.state.beat)) { if (performance.now() > deadline) throw new Error('chapter load timeout'); await new Promise(r => setTimeout(r, 100)); }
    G.loop.stop(); G.renderer.setPixelRatio(0.1);
    const load = { ms: Math.round(performance.now() - t0), beat: G.state.beat, programs: G.renderer.info.programs.length, texMB: +texMB().toFixed(1), tier: G.quality.tier };
    const errors = () => (H.errors || []).slice(0, 5);
    if (!breaks) { const r = await play(Math.round(sec * 60), every); return { load, ...r, sim: +G.time.now.toFixed(1), wallMs: Math.round(performance.now() - t0), errors: errors() }; }
    const B = makeBreaks(), phases = {};
    for (const k of breaks) {
      B[k].visible = true; phases[k] = await play(Math.round(sec * 60), every); B[k].visible = false;
      if (k === 'tex') for (const t of B.texList) t.dispose();
    }
    return { load, phases, wallMs: Math.round(performance.now() - t0), errors: errors() };
  }

  /** the world route: mount at once, ride the waypoints at a gallop, stop and look round for the last LOOK seconds */
  function worldDriver(W, total) {
    const WP = [{ x: -8, z: 30 }, { x: 34, z: 56 }, { x: 60, z: 62 }, { x: 80, z: 100 }], LOOK = 6;
    let t = 0, k = 0, asked = false;
    return { update(dt) {
      t += dt;
      const pl = G.actors.player, camel = G.actors.camels.get(W.region.heroes.camels[0]);
      if (G.state.mode !== 'play') { G.input.feed({ move: { x: 0, y: 0 }, hold: [] }); return; }
      if (!pl.mounted) { if (!asked && camel) { asked = true; const p = pl.mount(camel); if (p && p.catch) p.catch(() => {}); } G.input.feed({ move: { x: 0, y: 0 }, hold: [] }); return; }
      if (t > total - LOOK) { G.input.feed({ move: { x: 0, y: 0 }, look: { x: 1.1 * dt, y: 0 }, hold: [] }); return; }
      const q = WP[Math.min(k, WP.length - 1)], d = Math.hypot(q.x - pl.pos.x, q.z - pl.pos.z);
      if (d < 6 && k < WP.length - 1) k++;
      let a = Math.atan2(q.x - pl.pos.x, q.z - pl.pos.z) - pl.yaw; a = Math.atan2(Math.sin(a), Math.cos(a));
      G.input.feed({ move: { x: Math.max(-1, Math.min(1, -a * 2.2)), y: d < 4 ? 0 : Math.abs(a) < 1.6 ? 1 : 0.3 }, hold: [] });
    } };
  }

  async function world({ beat = 'w_free', leg = 1, sec = 30, every = 1 }) {
    const t0 = performance.now();
    const ov = G.loop.systems.findIndex(s => s.sys === (G.dev && G.dev.overlay)); if (ov >= 0) G.loop.systems.splice(ov, 1);
    document.querySelectorAll('body > pre').forEach(e => e.remove());
    G.state.fastText = false;
    const W = installWorld(G, { flags: FLAG_DEFAULTS, levels: LEVELS });
    // Stage the actual slice scene to measure, without playing all preceding story beats.
    const stray = beat === 'w_stray';
    W.progress.stage = stray ? 'free' : beat.slice(2);
    if (beat !== 'w_night' && beat !== 'w_free') { W.progress.day = 1; W.progress.phase = 'morning'; }
    if (stray) {
      const run = startStray(W.progress, 1899);
      if (!run) throw new Error('Could not stage the stray activity');
      Object.assign(run, { leg, checkpoint: leg, elapsed: 60 });
    }
    W.data.character.name = 'راكان';
    W.start();
    const deadline = performance.now() + 600000;
    while (!(G.state.beat === beat && ['play', 'cine', 'dialogue'].includes(G.state.mode))) { if (performance.now() > deadline) throw new Error('world load timeout'); await new Promise(r => setTimeout(r, 100)); }
    G.loop.stop(); G.renderer.setPixelRatio(0.1);
    if (beat === 'w_free') {
      // the ridge wolves: ch3's pack ringed on the ridge (instanced silhouettes and eyes) + one full hero wolf on its crest, facing the camp
      const R = W.region.level.pois.ridge, A = animalModule();
      const wolf = (A ? A.createAnimal : createQuadruped)(G, 'wolf', { name: 'gateRidgeWolf', scale: 1.22, tint: 0x6e6258 });
      wolf.place(R.x + 6, R.z - 2, Math.atan2(-R.x, -R.z)); if (wolf.setVisible) wolf.setVisible(true);
      G.actors.wolves.spawnPack({ cx: R.x, cz: R.z, radius: 12, arc: { centerYaw: Math.PI, width: Math.PI } });
    }
    const load = { ms: Math.round(performance.now() - t0), beat: G.state.beat, programs: G.renderer.info.programs.length, texMB: +texMB().toFixed(1), tier: G.quality.tier };
    G.loop.add(beat === 'w_free' ? worldDriver(W, sec) : driver(), 1);
    const r = await play(Math.round(sec * 60), every);
    return { load, ...r, sim: +G.time.now.toFixed(1), wallMs: Math.round(performance.now() - t0), errors: (H.errors || []).slice(0, 5),
      route: { mounted: !!G.actors.player.mounted, x: +G.actors.player.pos.x.toFixed(1), z: +G.actors.player.pos.z.toFixed(1) } };
  }

  return { moment, world };
}
