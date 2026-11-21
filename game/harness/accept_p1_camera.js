/**
 * Acceptance checks for group p1_camera (phase-1 playtest round: the camera tells the story).
 *   node tools/shot.cjs "/harness/harness.html?m=accept_p1_camera&test=1" --quiet \
 *     --until "window.__harness && (window.__harness.ready || window.__harness.error)" --print "await window.__harness.api.run()"
 * Params: &only=P1-01,C2-01,…  (any subset of the item ids below)
 * Everything is measured on the real game (director + chapters + bot) at 844×390, from public state only, so the same file
 * runs on the baseline build (before numbers) and on the fixed build:
 *  - dialogue lines are played at reading pace (fastText OFF while a dialogue is open; ON elsewhere so the bot gets there fast);
 *    each line with an on-scene speaker is sampled 1.3 s after it appears (the camera has settled);
 *  - "visible" = the point projects inside the frame (and above the dialogue panel for heads), and a ray from the lens to it hits no
 *    opaque mesh of another actor / camel / prop (materials < 50 % opacity = faded cloth do not count) and no terrain;
 *  - head size = projected distance between 6 cm under and 17 cm over the head bone, along the camera's up axis.
 * Debug: api.goto({ ch, beat, block, line, choices, flags }) stops at that dialogue line (for screenshots); api.sampleNow().
 */
import * as THREE from 'three';

export const assets = [];

const DEG = Math.PI / 180;
const SETTLE = 1.3;                       // s after a line appears before it is measured
// emotional lines that must be closer (head ≥ CLOSE_PX)
const CLOSE_LINES = ['c1_mud.eyes:2', 'c2_wall.fuhaid:4', 'c2_storm.found:0', 'c2_dusk.back:0', 'c2_dusk.sip:0', 'c3_alpha.win:4'];
const NEAR_PX = 22, FAR_PX = 11, CLOSE_PX = 34, FAR_M = 9;
// the star lessons: the Sheikh's lines that explain the star are a voice over the sky (the star must be on screen — C3-01 checks
// them); his closing remark of each payoff goes to his face (C3-10 — P1-01 checks it, C3-01 skips it and Dhari's reply after it)
const STAR_VO = ['c3_polaris.dipper:1', 'c3_polaris.dipper:2', 'c3_polaris.jady:1', 'c3_suhail.found:1', 'c3_suhail.found:2'];
const STAR_FACE = ['c3_polaris.dipper:4', 'c3_polaris.jady:2', 'c3_polaris.jady:3', 'c3_suhail.found:4'];

export async function run(G, P) {
  const hs = () => window.__hs;
  const flush = async () => { for (let k = 0; k < 10; k++) await null; };
  let ticks = 0;
  async function tick(n = 1, render = false) {
    for (let i = 0; i < n; i++) {
      G.loop.render = render && i === n - 1; G.loop.tick(1 / 60); await flush(); ticks++;
      if (ticks % 300 === 0) await new Promise(r => setTimeout(r, 0));
    }
  }
  const cam = G.camera, PL = () => G.actors.player;
  const W = () => G.renderer.domElement.clientWidth || 844, H = () => G.renderer.domElement.clientHeight || 390;
  const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _d = new THREE.Vector3(), _up = new THREE.Vector3(), _q = new THREE.Vector3();
  const rc = new THREE.Raycaster();

  // ------------------------------------------------------------------------------------------ geometry probes
  function headOf(actor, out) {
    const s = actor && actor.socket && actor.socket('head');
    if (s && s.parent && s.parent.isBone) return s.getWorldPosition(out);
    return out.copy(actor.root.position).setY(actor.root.position.y + actor.height * 0.9);
  }
  /** screen position of a world point at the canvas size (px, y down); inF = inside the frustum */
  function proj(p) {
    _v.copy(p).project(cam);
    return { x: (_v.x + 1) / 2 * W(), y: (1 - _v.y) / 2 * H(), inF: _v.z > -1 && _v.z < 1 && Math.abs(_v.x) <= 1 && Math.abs(_v.y) <= 1 };
  }
  function panelTop() {
    const el = document.querySelector('.dlg'); if (!el || el.classList.contains('hidden')) return H();
    const r = el.getBoundingClientRect(), c = G.renderer.domElement.getBoundingClientRect();
    const nm = el.querySelector('.name'); let top = r.top; if (nm && nm.textContent) top = Math.min(top, nm.getBoundingClientRect().top);
    return top - c.top;
  }
  const isUnder = (o, root) => { for (let q = o; q; q = q.parent) if (q === root) return true; return false; };
  const visibleChain = o => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };
  /** opaque meshes that can hide a face: actors, camels, props (no terrain/sky/particles/instanced scatter) */
  function occluders(exclude) {
    const list = [];
    G.scene.traverse(o => {
      if (!(o.isMesh || o.isSkinnedMesh) || o.isInstancedMesh || o.renderOrder >= 10) return;
      if (!visibleChain(o)) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!m || (m.transparent && m.opacity < 0.5) || m.blending === THREE.AdditiveBlending) return;
      for (const ex of exclude) if (ex && isUnder(o, ex)) return;
      list.push(o);
    });
    return list;
  }
  const nameOf = o => {
    for (let q = o; q; q = q.parent) if (q.parent && q.parent.name === 'props-level') return 'prop:' + (q.name || '?');   // which prop
    for (let q = o; q; q = q.parent) if (q.name && q.parent === G.scene) return q.name;
    for (let q = o; q; q = q.parent) if (q.name) return q.name; return '?';
  };
  /** ray lens → p: first opaque hit nearer than the point (minus `slack` m) or terrain; null when clear */
  function blocker(p, exclude, slack = 0.25) {
    const cp = cam.position; _d.subVectors(p, cp); const L = _d.length(); _d.normalize();
    // terrain: march
    const T = G.world.terrain;
    for (let s = 0.4; s < L - slack; s += 0.4) { const x = cp.x + _d.x * s, y = cp.y + _d.y * s, z = cp.z + _d.z * s; if (y < T.heightAt(x, z) - 0.05) return 'terrain'; }
    rc.set(cp, _d); rc.far = Math.max(0.01, L - slack); rc.near = 0.05;
    const hits = rc.intersectObjects(occluders(exclude), false);
    return hits.length ? nameOf(hits[0].object) : null;
  }
  /** apparent head height (px) and facing angle (deg, 0 = looks into the lens) of an actor */
  function headStats(actor) {
    headOf(actor, _w);
    _up.set(0, 1, 0).applyQuaternion(cam.quaternion);
    const top = proj(_q.copy(_w).addScaledVector(_up, 0.17)), bot = proj(_v.copy(_w).addScaledVector(_up, -0.06));
    const px = Math.hypot(top.x - bot.x, top.y - bot.y);
    // facing: actor forward (head socket +Z when it has one, else body yaw) vs head→lens
    let fx = Math.sin(actor.yaw !== undefined ? actor.yaw : actor.root.rotation.y), fz = Math.cos(actor.yaw !== undefined ? actor.yaw : actor.root.rotation.y);
    const s = actor.socket && actor.socket('head');
    if (s && s.parent && s.parent.isBone) { s.getWorldDirection(_d); const l = Math.hypot(_d.x, _d.z); if (l > 0.3) { fx = _d.x / l; fz = _d.z / l; } }
    const tx = cam.position.x - _w.x, tz = cam.position.z - _w.z, tl = Math.hypot(tx, tz) || 1;
    const facing = Math.acos(Math.max(-1, Math.min(1, (fx * tx + fz * tz) / tl))) / DEG;
    return { px, facing };
  }
  /** full sample of one actor's head: in frame, above the panel, not occluded, size, facing */
  function sampleHead(actor, { exclude = [] } = {}) {
    cam.updateMatrixWorld(true); G.scene.updateMatrixWorld(true);
    const hp = headOf(actor, new THREE.Vector3()); const eye = hp.clone().add(_v.set(0, 0.08, 0));
    const s = proj(eye), top = panelTop();
    const inFrame = s.inF && s.x >= 4 && s.x <= W() - 4 && s.y >= 4;
    const abovePanel = s.y < top - 2;
    const by = inFrame ? blocker(eye, [actor.root, ...exclude]) : 'offscreen';
    const st = headStats(actor);
    const camHead = cam.position.distanceTo(hp);
    return { x: Math.round(s.x), y: Math.round(s.y), inFrame, abovePanel, occludedBy: by, px: +st.px.toFixed(1), facing: Math.round(st.facing), camDist: +camHead.toFixed(2) };
  }

  // ------------------------------------------------------------------------------------------ driving the real game
  let lineEv = null, openEv = null, lineN = 0, lines = [], realtimeRun = false;
  const offs = [];
  function listen() {
    offs.push(G.events.on('dialogue:open', e => { openEv = { id: e && e.id, t: G.time.now }; lineN = 0; G.state.fastText = false; }));
    offs.push(G.events.on('dialogue:line', e => { lineEv = { id: openEv ? openEv.id : null, i: lineN++, who: e.who, t0: G.time.now, sampled: false }; lines.push(lineEv); }));
    offs.push(G.events.on('dialogue:close', () => { openEv = null; lineEv = null; G.state.fastText = !realtimeRun; }));
  }
  function unlisten() { while (offs.length) { const f = offs.pop(); if (f) f(); } }
  const npcOf = who => G.actors.npcs.get(who);

  /**
   * Cold-start a beat and play it: the bot drives play mode (fast), dialogues run at reading pace and each line calls onLine(line)
   * once at SETTLE s; `stop(state)` ends early; `perTick` runs every tick in play/cine mode. Returns { beatsSeen, steps, errors }.
   */
  async function play({ ch, beat, choices = {}, flags = null, until = null, maxSteps = 9000, onLine = null, perTick = null, stop = null, botOff = null, realtime = false }) {
    G.state.autoChoice = choices; G.state.autoPlay = realtime; G.state.fastText = !realtime; realtimeRun = realtime;
    const err0 = hs().errors.length;
    if (flags) { G.state.flags = Object.assign({}, G.state.flags, flags); G.save.data.flags = { ...G.state.flags }; G.save.data.cp = null; }
    lines = []; lineEv = null; openEv = null;
    await hs().chapter(ch, beat);
    if (flags) Object.assign(G.state.flags, flags);
    const seen = [beat]; let steps = 0, tapT = 0;
    while (steps < maxSteps) {
      const st = G.state;
      if (st.beat !== seen[seen.length - 1]) { seen.push(st.beat); if (until && st.beat === until) break; }
      if (st.chapter !== ch || st.mode === 'end') break;
      if (st.mode === 'loading') { await new Promise(r => setTimeout(r, 25)); G.loop.render = false; G.loop.tick(1 / 60); continue; }
      let feed = null;
      if (st.mode === 'dialogue' && lineEv) {
        const age = G.time.now - lineEv.t0;
        if (!lineEv.sampled && age >= SETTLE) { lineEv.sampled = true; if (onLine) await onLine(lineEv); if (stop && stop()) break; }   // (before the tap: goto shows this line)
        feed = { move: { x: 0, y: 0 }, hold: [] };
        if (lineEv.sampled) { tapT -= 1 / 60; if (tapT <= 0) { tapT = 0.12; feed.press = ['skip']; } }
        G.input.feed(feed);
      } else if (st.mode === 'dialogue') {
        G.input.feed({ move: { x: 0, y: 0 }, hold: [] });           // a choice: autoChoice picks it (fastText is on outside talks)
      } else if (st.mode === 'play' && !(botOff && botOff())) {
        hs().bot.tick(1 / 60);
        if (G.sys.interact.current) G.input.feed({ move: { x: 0, y: 0 } });   // a player stops when the prompt shows (the bot alone walks to 0.9 m)
      }
      if (perTick) await perTick(steps);
      if (stop && stop()) break;
      G.loop.render = false; G.loop.tick(1 / 60); await flush(); steps++; ticks++;
      if (ticks % 300 === 0) await new Promise(r => setTimeout(r, 0));
    }
    G.loop.render = true; realtimeRun = false; G.state.fastText = true; G.state.autoPlay = false;
    return { beatsSeen: seen, steps, errors: hs().errors.slice(err0) };
  }

  // ------------------------------------------------------------------------------------------ P1-01 (+C2-03 C3-10 C4-04 C5-09 C5-23)
  // every dialogue scene of the story; the bot walks/warps there, dialogues play at reading pace
  const TALK_RUNS = [
    { ch: 1, beat: 'c1_scream', until: 'c1_trail' },              // p2_opening: ch1 «الوضحا» (was c1_wake…c1_firasa, c1_decision)
    { ch: 1, beat: 'c1_mud' },
    { ch: 2, beat: 'c2_march', until: 'c2_wall', choices: { c2_ration: 'elder' } },
    { ch: 2, beat: 'c2_ration', until: 'c2_wall', choices: { c2_ration: 'child' } },
    { ch: 2, beat: 'c2_wall', until: 'c2_return', choices: {} },
    { ch: 2, beat: 'c2_dusk', choices: {}, flags: { ration: 'child' } },
    { ch: 3, beat: 'c3_fire', until: 'c3_polaris', flags: { ration: 'elder' } },
    { ch: 3, beat: 'c3_polaris', until: 'c3_wolves' },
    { ch: 3, beat: 'c3_wolves', until: 'c3_alpha' },
    { ch: 3, beat: 'c3_alpha', until: 'c3_suhail', flags: { sawWolfPrint: true } },
    { ch: 3, beat: 'c3_suhail' },
    { ch: 4, beat: 'c4_stranger', until: 'c4_collapse', choices: { c4_stranger: true } },
    { ch: 4, beat: 'c4_stranger', until: 'c4_collapse', choices: { c4_stranger: false } },
    { ch: 4, beat: 'c4_collapse', until: 'c4_search', flags: { gaveWater: true } },
    { ch: 5, beat: 'c5_words', until: 'c5_stare', choices: { 'c5_words.r1': 'c', 'c5_words.r2': 'a' }, flags: { leftRifle: true } },
    { ch: 5, beat: 'c5_verdict', until: 'c5_signal', flags: { gaveWater: true, haybah: 3 } },
    { ch: 5, beat: 'c5_signal', until: 'c5_staff', flags: { gaveWater: false } },
    { ch: 5, beat: 'c5_staff', until: 'c5_end', flags: { gaveWater: true, ration: 'child' } },
  ];
  async function p101() {
    const rows = [], per = {};
    const pick = P.runs ? P.runs.split(',').map(Number) : null;
    for (const [ri, R] of TALK_RUNS.entries()) {
      if (pick && !pick.includes(ri)) continue;
      const out = await play({ ...R, maxSteps: 14000, onLine: async ln => {
        const key = `${ln.id}:${ln.i}`, n = npcOf(ln.who);
        if (ln.who === 'narrator' || ln.who === 'dhari' || !n || STAR_VO.includes(key)) return;
        const d = Math.hypot(n.pos.x - PL().pos.x, n.pos.z - PL().pos.z);
        if (d > 40 && n.actor.root.getWorldPosition(_v).distanceTo(cam.position) > 30) return;   // an off-scene voice (far from Dhari AND the lens)
        const s = sampleHead(n.actor);
        const need = CLOSE_LINES.includes(key) ? CLOSE_PX : d > FAR_M ? FAR_PX : NEAR_PX;
        const ok = s.inFrame && s.abovePanel && !s.occludedBy && s.px >= need;
        rows.push({ key, who: ln.who, d: +d.toFixed(1), need, ok, ...s, camMode: G.actors.cam.mode + (G.actors.cam.talking ? '/talk' : '') });
      } });
      per[`${R.beat}${R.choices && Object.keys(R.choices).length ? JSON.stringify(R.choices) : ''}`] = { beats: out.beatsSeen.join('>'), errors: out.errors.length };
    }
    const bad = rows.filter(r => !r.ok);
    const chap = {}; for (const r of rows) { const c = r.key.slice(0, 2); chap[c] = chap[c] || { n: 0, ok: 0 }; chap[c].n++; if (r.ok) chap[c].ok++; }
    const pass = (pick ? rows.length > 0 : rows.length >= 60) && bad.length === 0;
    return { pass, detail: `${rows.length - bad.length}/${rows.length} NPC lines framed (in frame, above the panel, unoccluded, head ≥ ${NEAR_PX}px near / ${FAR_PX}px far / ${CLOSE_PX}px emotional); by chapter ${JSON.stringify(chap)}`,
      bad: bad.slice(0, 40).map(r => `${r.key} ${r.who} d${r.d} ${r.inFrame ? '' : 'OFF '}${r.abovePanel ? '' : 'PANEL '}${r.occludedBy ? 'occ:' + r.occludedBy + ' ' : ''}${r.px}px/${r.need} f${r.facing} (${r.x},${r.y}) ${r.camMode}`),
      runs: per, rows: P.rows === '1' ? rows : undefined };
  }

  // ------------------------------------------------------------------------------------------ shared probes for the other items
  const sock = (actor, n, out) => { const k = actor.socket && actor.socket(n); if (k) return k.getWorldPosition(out); return out.copy(actor.root.position); };
  /** is world point p clear from the lens, ignoring `exclude` roots (faded cloth never counts) */
  function clear(p, exclude, slack = 0.15) { cam.updateMatrixWorld(true); G.scene.updateMatrixWorld(true); const s = proj(p); return { inF: s.inF, x: s.x, y: s.y, by: blocker(p, exclude, slack) }; }
  /** share of an 11×7 ray grid that hits a mesh under `roots` nearer than `maxD` */
  function coverage(roots, maxD) {
    cam.updateMatrixWorld(true); G.scene.updateMatrixWorld(true);
    const list = []; for (const r of roots) r.traverse(o => { if ((o.isMesh || o.isSkinnedMesh) && !o.isInstancedMesh && visibleChain(o)) list.push(o); });
    let hit = 0, tot = 0;
    for (let iy = 0; iy < 7; iy++) for (let ix = 0; ix < 11; ix++) {
      _v.set((ix + 0.5) / 11 * 2 - 1, (iy + 0.5) / 7 * 2 - 1, 0.5).unproject(cam); _d.subVectors(_v, cam.position).normalize();
      rc.set(cam.position, _d); rc.near = 0.05; rc.far = maxD; tot++; if (rc.intersectObjects(list, false).length) hit++;
    }
    return hit / tot;
  }
  /** min distance (m) from the lens to a humanoid's body axis (feet → head) */
  function lensToBody(actor) {
    const a = actor.root.getWorldPosition(new THREE.Vector3()), b = headOf(actor, new THREE.Vector3()), c = cam.position;
    const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, c.clone().sub(a).dot(ab) / ab.lengthSq()));
    return c.distanceTo(a.addScaledVector(ab, t));
  }
  const pct = (a, f) => a.length ? +(a.filter(f).length / a.length).toFixed(3) : 0;
  /** on-screen gap (px) between a target sphere (centre p, radius R m) and the hero's head + neck (capsule ghutra → chest); < 0 = overlap */
  function screenSep(p, R, hero) {
    cam.updateMatrixWorld(true); G.scene.updateMatrixWorld(true);
    const k = (H() / 2) / Math.tan(cam.fov * DEG / 2);
    const rad = (q, r) => r / Math.max(0.05, q.clone().sub(cam.position).dot(cam.getWorldDirection(new THREE.Vector3()))) * k;
    const hTop = headOf(hero, new THREE.Vector3()).add(_v.set(0, 0.12, 0)), chest = sock(hero, 'back', new THREE.Vector3()).add(_v.set(0, 0.25, 0));
    const a = proj(hTop), b = proj(chest), t = proj(p);
    const abx = b.x - a.x, aby = b.y - a.y, l2 = abx * abx + aby * aby || 1, u = Math.max(0, Math.min(1, ((t.x - a.x) * abx + (t.y - a.y) * aby) / l2));
    const dpx = Math.hypot(t.x - (a.x + abx * u), t.y - (a.y + aby * u));
    return dpx - rad(p, R) - Math.max(rad(hTop, 0.19), rad(chest, 0.24));
  }
  const caravanRoots = () => { const w = G.actors.camels.get('wadha'); return [...G.actors.camels.all.filter(c => c !== w).map(c => c.root), ...G.actors.npcs.all.map(n => n.actor.root).filter(r => !w || !isUnder(r, w.root))]; };

  /** C2-01 / C4-05: the lead rider stays visible over the string behind him */
  function leadSample() {
    const a = PL().actor, w = G.actors.camels.get('wadha'), ex = [w ? w.root : a.root, a.root];
    const head = headOf(a, new THREE.Vector3()), chest = sock(a, 'back', new THREE.Vector3()).add(_v.set(0, 0.15, 0));
    const roots = caravanRoots(), d = cam.position.distanceTo(head);
    const hit = p => { const s = clear(p, ex, 0.1); if (!s.inF) return 'off'; return s.by; };
    return { head: hit(head), chest: hit(chest), cov: +coverage(roots, d - 0.3).toFixed(3), pitch: +(G.actors.cam.pitch / DEG).toFixed(1) };
  }
  function leadVerdict(S) {
    const headOk = pct(S, s => !s.head), chestOk = pct(S, s => !s.chest), covMean = S.length ? S.reduce((a, s) => a + s.cov, 0) / S.length : 1, covMax = Math.max(0, ...S.map(s => s.cov));
    const pass = S.length >= 18 && headOk >= 0.97 && chestOk >= 0.9 && covMean <= 0.1 && covMax <= 0.22;
    const occ = {}, occC = {}; S.forEach(s => { if (s.head) occ[s.head] = (occ[s.head] || 0) + 1; if (s.chest) occC[s.chest] = (occC[s.chest] || 0) + 1; });
    return { pass, detail: `${S.length} samples: hero head visible ${headOk}, chest ${chestOk}; screen covered by the string in front of him mean ${covMean.toFixed(3)} max ${covMax.toFixed(3)}; pitch ${Math.min(...S.map(s => s.pitch))}–${Math.max(...S.map(s => s.pitch))}°; head blocked by ${JSON.stringify(occ)}, chest by ${JSON.stringify(occC)}` };
  }
  async function c201() {
    const S = []; let t0 = null;
    await play({ ch: 2, beat: 'c2_march', until: 'c2_ration', maxSteps: 60 * 75, perTick: async step => {
      if (G.state.mode !== 'play' || !G.sys.objectives.current) return;
      if (t0 === null) t0 = G.time.now;
      const t = G.time.now - t0;
      if (t > 2 && step % 45 === 0) S.push(leadSample());
    }, stop: () => t0 !== null && G.time.now - t0 > 48 });
    return leadVerdict(S);
  }
  async function c405() {
    const S = []; let t0 = null; const man = () => G.sys.director.level.poi('stranger');
    await play({ ch: 4, beat: 'c4_stranger', until: 'c4_collapse', maxSteps: 60 * 60, botOff: () => true, perTick: async step => {
      if (G.state.mode !== 'play' || !G.sys.objectives.current || !PL().mounted) return;
      if (t0 === null) t0 = G.time.now;
      const t = G.time.now - t0;
      if (t < 14) G.input.feed({ move: { x: 0, y: 0 }, hold: [] });   // the playtester's idle start: the string closes up behind him
      else hs().bot.steer(man(), 1);
      if (t > 1.5 && step % 30 === 0) S.push(leadSample());
    }, stop: () => t0 !== null && (Math.hypot(PL().pos.x - man().x, PL().pos.z - man().z) < 9 || G.time.now - t0 > 50) });
    return leadVerdict(S);
  }

  /** C2-02: the consequence shot of the ration never puts the lens inside a body; the subject is in frame and clear */
  async function c202() {
    const res = {}; let pass = true;
    for (const v of ['elder', 'child', 'self']) {
      const S = []; let placed = false, idx = { elder: 3, child: 2, self: 0 }[v];
      await play({ ch: 2, beat: 'c2_ration', until: 'c2_wall', choices: { c2_ration: v }, maxSteps: 60 * 90, perTick: async () => {
        if (!placed && G.ui.dialogue.choosing) { placed = true; PL().teleport(0.45, -15.27, -Math.PI / 2); }   // the playtest spot: on the line between the shot and the Sheikh
        if (G.state.mode === 'dialogue' && lineEv && lineEv.id === 'c2_ration.' + v && lineEv.i === idx) {
          const age = G.time.now - lineEv.t0;
          if ([0.1, 0.5, 0.9, 1.25].some(a => Math.abs(age - a) < 0.009)) {
            const subj = v === 'self' ? PL().actor : npcOf(v === 'child' ? 'fuhaid' : 'mani').actor;
            const bodies = [PL().actor, ...G.actors.npcs.all.map(n => n.actor)];
            const minBody = Math.min(...bodies.filter(b => b !== subj).map(lensToBody));
            const h = sampleHead(subj);
            S.push({ age: +age.toFixed(2), minBody: +minBody.toFixed(2), head: h.inFrame && !h.occludedBy, by: h.occludedBy, px: h.px });
          }
        }
      } });
      const ok = S.length >= 4 && S.every(s => s.minBody >= 0.5 && s.head);
      if (!ok) pass = false;
      res[v] = S;
    }
    return { pass, detail: Object.entries(res).map(([k, S]) => `${k}: ` + S.map(s => `t${s.age} lens↔body ${s.minBody}m subject ${s.head ? 'clear' : 'HIDDEN(' + s.by + ')'} ${s.px}px`).join(' | ')).join(' ‖ ') };
  }

  /** C3-01: during the payoff lines the star being explained is on screen, above the panel, not behind Dhari */
  function starSample(ids) {
    cam.updateMatrixWorld(true); G.scene.updateMatrixWorld(true);
    const stars = G.world.sky.stars, out = [];
    for (const id of ids) {
      stars.dir(id, _q); const p = cam.position.clone().addScaledVector(_q, 60);
      const s = proj(p), top = panelTop();
      let by = null;
      if (s.inF) { rc.set(cam.position, _q); rc.near = 0.05; rc.far = 60; const hits = rc.intersectObjects(occluders([]), false); if (hits.length) by = nameOf(hits[0].object); }
      out.push({ id, ok: s.inF && s.y < top - 2 && !by, x: Math.round(s.x), y: Math.round(s.y), by });
    }
    return out;
  }
  async function c301() {
    const S = [];
    const want = { 'c3_polaris.dipper': ['megrez', 'phecda', 'merak', 'dubhe', 'alioth', 'mizar'], 'c3_polaris.jady': ['polaris', 'dubhe', 'merak'], 'c3_suhail.found': ['canopus'] };
    const onLine = async ln => { const key = `${ln.id}:${ln.i}`; if (want[ln.id] && !STAR_FACE.includes(key)) S.push({ key, stars: starSample(want[ln.id]) }); };
    await play({ ch: 3, beat: 'c3_polaris', until: 'c3_wolves', maxSteps: 60 * 120, onLine });
    await play({ ch: 3, beat: 'c3_suhail', maxSteps: 60 * 120, onLine });
    const all = S.flatMap(s => s.stars), bad = S.flatMap(s => s.stars.filter(x => !x.ok).map(x => `${s.key} ${x.id} (${x.x},${x.y})${x.by ? ' behind ' + x.by : ''}`));
    return { pass: S.length >= 10 && bad.length === 0, detail: `${all.length - bad.length}/${all.length} star checks over ${S.length} payoff lines visible (in frame, above the panel, unoccluded)`, bad: bad.slice(0, 20) };
  }

  /** C3-07: the slow push onto the Sheikh survives dialogue taps; the beat's letterbox stays on */
  async function c307() {
    const S = []; let F = null;
    await play({ ch: 3, beat: 'c3_fire', until: 'c3_polaris', flags: { ration: 'elder' }, realtime: true, maxSteps: 60 * 240, onLine: async ln => {
      if (!/^c3_fire\.(ask|reveal|why|eyes)$/.test(ln.id)) return;
      F = F || G.sys.director.level.poi('fire');
      const T = G.world.terrain, start = new THREE.Vector3(F.x + 1.5, T.heightAt(F.x + 1.5, F.z - 5) + 1.55, F.z - 5), end = new THREE.Vector3(F.x + 0.1, T.heightAt(F.x + 0.1, F.z - 2.9) + 1.25, F.z - 2.9);
      const k = 1 - cam.position.distanceTo(end) / start.distanceTo(end);
      const lb = !!document.querySelector('.lb.top.on');
      S.push({ key: `${ln.id}:${ln.i}`, k: +k.toFixed(2), lb, mode: G.actors.cam.mode });
    } });
    const ask2 = S.find(s => s.key === 'c3_fire.ask:2'), ask1 = S.find(s => s.key === 'c3_fire.ask:1');
    const lbAll = pct(S, s => s.lb);
    const mono = S.slice(0, 6).every((s, i, a) => i === 0 || s.k >= a[i - 1].k - 0.01);
    // a fast reader (the bot taps every 0.55 s: the confession ends before the 22 s push is over) — the push must end with the
    // release, so the star search that follows runs under the sky camera and completes (it once stayed under a held push shot)
    const fast = await hs().bot.run(3, 'c3_fire', { until: 'c3_wolves', realtime: true, maxSteps: 12000 });
    G.state.fastText = true; G.state.autoPlay = false;
    const fastOk = !fast.timedOut && fast.beat === 'c3_wolves';
    const pass = !!ask2 && ask2.k < 0.5 && ask1.k < 0.35 && mono && lbAll === 1 && fastOk;
    return { pass, detail: `push progress at the first lines (0 = wide, 1 = end of the 22 s push): ${S.slice(0, 7).map(s => s.key.replace('c3_fire.', '') + '=' + s.k).join(' ')}; letterbox on during ${lbAll * 100}% of ${S.length} lines; fast reader c3_fire → ${fast.beat} in ${fast.steps} steps${fast.timedOut ? ' (TIMED OUT)' : ''}` };
  }

  /** C5-04: in the stare Thamer's head is never hidden by Dhari; the hold still completes */
  async function c504() {
    const S = []; let won = false;
    const out = await play({ ch: 5, beat: 'c5_stare', until: 'c5_verdict', realtime: true, flags: { haybah: 0 }, maxSteps: 60 * 60, perTick: async step => {
      const st = G.sys.steady;
      if (st.activeRequest && st.progress > 0.05 && step % 15 === 0) {
        const th = npcOf('thamer'); const h = sampleHead(th.actor), sep = screenSep(headOf(th.actor, new THREE.Vector3()).add(_v.set(0, 0.07, 0)), 0.14, PL().actor);
        S.push({ ok: h.inFrame && !h.occludedBy && sep >= 0, sep: Math.round(sep), by: h.occludedBy || (sep < 0 ? 'dhari(screen)' : null), px: h.px, aim: +(G.actors.cam.aimError(headOf(th.actor, new THREE.Vector3())) / DEG).toFixed(1), y: h.y });
      }
    } });
    won = out.beatsSeen.includes('c5_verdict');
    const okShare = pct(S, s => s.ok), occ = {}; S.forEach(s => { if (s.by) occ[s.by] = (occ[s.by] || 0) + 1; });
    return { pass: won && S.length >= 10 && okShare >= 0.97, detail: `${S.length} samples during the hold: Thamer's head clear of Dhari ${okShare} (blocked by ${JSON.stringify(occ)}; min gap ${Math.min(...S.map(s => s.sep))}px), head ${Math.min(...S.map(s => s.px))}–${Math.max(...S.map(s => s.px))}px, aim error ≤ ${Math.max(...S.map(s => s.aim))}°; hold won → c5_verdict: ${won}` };
  }

  /** C5-13: the last image stays the crane shot: no play mode / HUD and no follow camera from the crane to the end */
  async function c513() {
    const res = {}; let pass = true;
    for (const tap of [false, true]) {
      let craneAt = null; const S = []; let endAt = null;
      const well = () => G.sys.director.level.poi('well');
      await play({ ch: 5, beat: 'c5_staff', realtime: true, flags: { gaveWater: true, ration: 'child' }, maxSteps: 60 * 200, perTick: async step => {
        const T = G.world.terrain, w = well();
        if (craneAt === null && lines.some(l => l.id === 'c5_staff.last') && !openEv && G.actors.cam.mode === 'cine') craneAt = G.time.now;
        if (craneAt === null) return;
        if (tap && step % 36 === 0) G.input.feed({ press: ['skip'] });
        if (step % 15 === 0) {
          const end = new THREE.Vector3(w.x - 8, T.heightAt(w.x - 8, w.z - 22) + 34, w.z - 22);
          S.push({ t: +(G.time.now - craneAt).toFixed(2), mode: G.state.mode, beat: G.state.beat, cm: G.actors.cam.mode, dEnd: +cam.position.distanceTo(end).toFixed(2), dHero: +cam.position.distanceTo(PL().pos).toFixed(1) });
        }
        if (G.state.beat === 'c5_end' && endAt === null) endAt = G.time.now;
      } });
      // (the crane itself starts 10 m from the well and rises: "back at the hero" = the follow camera, or near him once it has risen)
      const playN = S.filter(s => s.mode === 'play').length, near = S.filter(s => s.cm !== 'cine' || (s.t > 3 && s.dHero < 12)).length;
      const afterCrane = S.filter(s => s.t > 11.3), held = afterCrane.every(s => s.dEnd < 0.6);
      const ok = S.length > 20 && playN === 0 && near === 0 && held && S.some(s => s.beat === 'c5_end');
      if (!ok) pass = false;
      res[tap ? 'tapping' : 'still'] = `${S.length} samples over ${S.length ? S[S.length - 1].t : 0}s: play-mode samples ${playN}, follow camera / back at the hero ${near}, held at the crane end after 11.3 s: ${held}, reached c5_end: ${S.some(s => s.beat === 'c5_end')}`;
    }
    return { pass, detail: JSON.stringify(res) };
  }

  /** P1-11: riding in to the Sheikh and the dismount are never filmed through the acacia canopy */
  async function p111() {
    const S = []; let started = false, t0 = 0;
    await play({ ch: 1, beat: 'c1_mud', maxSteps: 60 * 50, botOff: () => true, perTick: async step => {   // p2_opening: was c1_decision
      const pl = PL(), mani = npcOf('mani');
      if (!started && G.state.mode === 'play' && pl.mounted && pl.mode === 'mounted') { started = true; t0 = G.time.now; pl.teleport(11, 28, Math.atan2(mani.pos.x - 11, mani.pos.z - 28)); G.actors.cam.snap(); }
      if (!started) return;
      if (G.state.mode === 'play' && pl.mounted) hs().bot.steer(mani.pos, 1);
      if (step % 4 === 0 && G.time.now - t0 > 0.5 && G.state.mode !== 'dialogue') {
        const a = pl.actor, w = G.actors.camels.get('wadha'), ex = [a.root, w.root];
        const head = clear(headOf(a, new THREE.Vector3()), ex), chest = clear(sock(a, 'back', new THREE.Vector3()).add(_v.set(0, 0.15, 0)), ex);
        S.push({ t: +(G.time.now - t0).toFixed(2), mode: G.state.mode, head: head.inF ? head.by : 'off', chest: chest.inF ? chest.by : 'off' });
      }
    }, stop: () => lines.length > 0 && G.time.now - lines[0].t0 > 1.4 });
    const bad = S.filter(s => s.head || s.chest);
    const occ = {}; bad.forEach(s => { const k = s.head || s.chest; occ[k] = (occ[k] || 0) + 1; });
    return { pass: S.length >= 15 && bad.length === 0, detail: `${S.length} samples from the arrival through the dismount (until the first line): hero head+chest clear in ${S.length - bad.length} (blocked: ${JSON.stringify(occ)})`, bad: bad.slice(0, 8) };
  }

  /** P1-16: الوضحا's head is not hidden behind Dhari's during the calm hold (a player walks up to 5 m) */
  async function p116() {
    const S = []; let won = false;
    const out = await play({ ch: 1, beat: 'c1_calm', until: 'c1_ride', realtime: true, maxSteps: 60 * 80, botOff: () => true, perTick: async step => {
      const w = G.actors.camels.get('wadha'), pl = PL(), st = G.sys.steady;
      if (G.state.mode !== 'play') return;
      const d = Math.hypot(w.pos.x - pl.pos.x, w.pos.z - pl.pos.z);
      if (st.activeRequest) G.input.feed({ move: { x: 0, y: 0 }, hold: ['interact'] });
      else if (G.sys.interact.current) G.input.feed({ move: { x: 0, y: 0 }, hold: step % 40 < 20 ? ['interact'] : [] });
      else if (d > 4.6 && !G.sys.objectives.current) G.input.feed({ move: { x: 0, y: 0 }, hold: [] });
      else if (d > 4.6) hs().bot.steer(w.pos, 0.45);
      if (st.activeRequest && st.progress > 0.05 && step % 10 === 0) {
        const pts = [(w.head || w.root).getWorldPosition(new THREE.Vector3())];
        if (st.progress >= 0.36 && w.head) {   // stage 1 lowered her head: the shader turns it about the neck pivot (rig space y 1.5, z 0.72)
          const hy = w.head.position.y - 1.5, hz = w.head.position.z - 0.72, a = 0.95;
          pts.push(w.root.localToWorld(new THREE.Vector3(w.head.position.x, 1.5 + hy * Math.cos(a) - hz * Math.sin(a), 0.72 + hy * Math.sin(a) + hz * Math.cos(a))));
        }
        for (const hp of pts) { const c = clear(hp, [w.root], 0.3), sep = screenSep(hp, 0.26, pl.actor); S.push({ ok: c.inF && !c.by && sep >= 0, sep: Math.round(sep), by: c.inF ? (c.by || (sep < 0 ? 'dhari(screen)' : null)) : 'off', x: Math.round(c.x), y: Math.round(c.y), low: pts.length > 1 && hp === pts[1] }); }
      }
    } });
    won = out.beatsSeen.includes('c1_ride');
    const okShare = pct(S, s => s.ok), occ = {}; S.forEach(s => { if (s.by) occ[s.by] = (occ[s.by] || 0) + 1; });
    return { pass: won && S.length >= 8 && okShare >= 0.97, detail: `${S.length} samples during the hold (static + lowered head): her head clear of Dhari on screen ${okShare} (blocked by ${JSON.stringify(occ)}; min gap ${Math.min(...S.map(s => s.sep))}px); hold won → c1_ride: ${won}` };
  }

  /** P1-17 + و٤: at the well the lens is never inside it, the well is never faded while it is used, the pull shows hands + well mouth */
  function wellBox() {
    const L = G.sys.director.level, w = L.poi('well'), B = G.world.props.camBlockers || [];
    let best = null, bd = 1e9; for (const b of B) { const d = Math.hypot(b.x - w.x, b.z - w.z); if (d < bd) { bd = d; best = b; } }
    return bd < 2 ? best : null;
  }
  const inBox = (b, x, y, z, m = 0) => { const dx = x - b.x, dz = z - b.z, u = dx * b.c - dz * b.s, v = dx * b.s + dz * b.c; return Math.abs(u) < b.hx + m && Math.abs(v) < b.hz + m && y > b.y0 - m && y < b.y1 + m; };
  async function wellRun(ch, beat, spot, label) {
    const S = []; let placed = -1, pullT = null, footAt = -1;
    await play({ ch, beat, maxSteps: 60 * 40, realtime: true, botOff: () => true, perTick: async step => {
      const pl = PL(), L = G.sys.director.level, w = L.poi('well');
      if (footAt < 0 && !pl.mounted && pl.mode === 'foot') footAt = step;   // (a cold start after a ride dismounts first, then re-places him: wait for it)
      if (placed < 0 && footAt >= 0 && step - footAt > 15 && G.state.mode === 'play' && G.sys.objectives.current) { placed = step; pl.teleport(spot.x, spot.z, spot.yaw); G.actors.cam.snap(); }
      if (placed < 0) return;
      // the player sees the prompt, then presses and holds (a fresh press: the hold verb arms on the press)
      if (G.state.mode === 'play' && pullT === null) G.input.feed({ move: { x: 0, y: 0 }, hold: step - placed > 40 ? ['interact'] : [] });
      const v = G.sys.interact.verb, using = v && v.kind && v.progress > 0.25;   // (the first 0.4 s of the hold: the view may still be turning onto the well)
      if (pullT === null && G.actors.player.actor.clip === 'pull') pullT = G.time.now;
      const inPull = pullT !== null && G.time.now - pullT < 1.7;
      if (step % 6 === 0 && (using || inPull || (lines.length && G.state.mode === 'dialogue' && lines[0].id && /well|staff\.water/.test(lines[0].id)))) {
        cam.updateMatrixWorld(true); G.scene.updateMatrixWorld(true);
        const b = wellBox(), cp = cam.position, a = pl.actor;
        const op = b && b.mats && b.mats.length ? b.mats[0].opacity : 1;
        const hd = cp.distanceTo(headOf(a, new THREE.Vector3()));
        const row = { t: +(G.time.now - (pullT || G.time.now)).toFixed(2), phase: inPull ? 'pull' : using ? 'hold' : 'talk', inside: !!(b && inBox(b, cp.x, cp.y, cp.z, 0.05)), op: +op.toFixed(2), headDist: +hd.toFixed(2) };
        if (inPull) {
          // his own torso counts (seen from behind, the hands on the rope are hidden by his back); the ray stops 12 cm short of the hand
          const hr = clear(sock(a, 'handR', new THREE.Vector3()), [], 0.12), hl = clear(sock(a, 'handL', new THREE.Vector3()), [], 0.12);
          const wb = wellBox(), wellObj = G.world.props.root.children[0].children.find(o => o.name === 'well' && Math.hypot(o.position.x - w.x, o.position.z - w.z) < 2);
          const mp = new THREE.Vector3(w.x, G.world.terrain.heightAt(w.x, w.z) + 1.0, w.z), mc = clear(mp, wellObj ? [wellObj] : [], 0.6);
          row.hands = (hr.inF && !hr.by) || (hl.inF && !hl.by); row.mouth = mc.inF && mc.y < H() - 4 && !mc.by; row.mouthBy = mc.by; void wb;
        }
        S.push(row);
      }
    }, stop: () => lines.length > 0 && G.state.mode === 'dialogue' && lineEv && lineEv.i >= 1 && lineEv.sampled });
    const pulls = S.filter(s => s.phase === 'pull');
    const bad = S.filter(s => s.inside || s.op < 0.95 || s.headDist < 1.6 || (s.phase === 'pull' && !(s.hands && s.mouth)));
    const where = {}; bad.forEach(s => { where[s.phase] = (where[s.phase] || 0) + 1; });
    return { ok: S.length >= 6 && pulls.length >= 3 && bad.length === 0, txt: `${label}: ${S.length} samples (${pulls.length} in the pull): lens inside the well ${S.filter(s => s.inside).length}, well faded ${S.filter(s => s.op < 0.95).length} (min opacity ${Math.min(1, ...S.map(s => s.op))}), lens < 1.6 m from his head ${S.filter(s => s.headDist < 1.6).length} (min ${Math.min(99, ...S.map(s => s.headDist))} m), pull frames without hands+well mouth ${pulls.filter(s => !(s.hands && s.mouth)).length}${bad.length ? '; bad by phase ' + JSON.stringify(where) : ''}` };
  }
  // p2_opening: chapter 1 no longer has a player pull at the well (the Sheikh pulls in a cinematic — accept_opening O-07 films it);
  // the player's pull at a well is c5_staff's: P1-17 and و٤ keep checking it there, from three sides
  async function p117() {
    const east = await wellRun(5, 'c5_staff', { x: 9.6, z: 253.4, yaw: -Math.PI / 2 }, 'c5 east side, view looking west');
    const west = await wellRun(5, 'c5_staff', { x: 6.8, z: 251.6, yaw: 0 }, 'c5 well front');
    return { pass: east.ok && west.ok, detail: east.txt + ' ‖ ' + west.txt };
  }
  async function w4() {
    const b = await wellRun(5, 'c5_staff', { x: 6.8, z: 251.6, yaw: 0 }, 'c5 well front');
    const c = await wellRun(5, 'c5_staff', { x: 8.6, z: 256.0, yaw: 0 }, 'c5 far side, view looking south');
    return { pass: b.ok && c.ok, detail: [b.txt, c.txt].join(' ‖ ') };
  }

  // ------------------------------------------------------------------------------------------ items
  const ITEMS = { 'P1-01': p101, 'C2-01': c201, 'C4-05': c405, 'C2-02': c202, 'C3-01': c301, 'C3-07': c307, 'C5-04': c504, 'C5-13': c513, 'P1-11': p111, 'P1-16': p116, 'P1-17': p117, 'و٤': w4 };
  return {
    sampleHead, play, headOf, blocker, proj,
    async run() {
      listen();
      const only = P.only ? P.only.split(',') : Object.keys(ITEMS);
      const items = {};
      for (const k of only) {
        if (!ITEMS[k]) continue;
        try { items[k] = await ITEMS[k](); } catch (e) { items[k] = { pass: false, detail: 'threw: ' + String(e && e.stack || e).slice(0, 600) }; }
      }
      unlisten();
      return { items, errors: hs().errors.slice(0, 10) };
    },
    /** stop at a dialogue line (screenshots): { ch, beat, block, line, choices, flags } */
    async goto(spec) {
      listen(); let hit = null;
      await play({ ...spec, maxSteps: spec.maxSteps || 14000, onLine: async ln => { if (ln.id === spec.block && ln.i === spec.line) hit = ln; }, stop: () => !!hit });
      unlisten(); if (hit) G.state.fastText = false; await tick(1, true);    // (play() turned fast text back on: it would end the line)
      const n = hit && npcOf(hit.who);
      return { hit: !!hit, who: hit && hit.who, sample: n ? sampleHead(n.actor) : null, cam: cam.position.toArray().map(v => +v.toFixed(2)), mode: G.state.mode };
    },
  };
}
