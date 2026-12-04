#!/usr/bin/env node
/**
 * P6-MOTION animation checks. Exit 0 = pass. One JSON line { gate: 'anim', pass, items } on stdout (verify_checks style), details on
 * stderr. Reads the BUILT models (app/public/assets/models/*.glb, meshopt-decoded), the manifest, game/assets.sources.json and the
 * game's own timing tables (combat.js TIMING, raiders.js CLIP — imported, never copied here).
 *
 *   node tools/check_anim.cjs              all three checks
 *   node tools/check_anim.cjs --measure    print the right / left hand speed peaks of every attack window (no verdict)
 *
 *   1 names    every clip the code asks for exists ON each character that can ask for it (no FALLBACK stand-in): the action tables
 *              below (dhari; raider + leader; leader-only; matchlock raiders), each name proved to appear in the code that plays it, every
 *              literal play / overlay name in combat.js, rifle.js, player.js, raiders.js, wolves.js in some table, and the chapter poses
 *   2 distinct one clip never serves two of the actions the brief keeps apart (guard / parry, get-up / kneel-down, counter /
 *              opening slash, deflect recoil / hit reaction, stagger / heavy hit, the three dodges, sit-up / sit, fall / combat knockdown):
 *              compared by SOURCE (file + trim + mirror + rotate in assets.sources.json), so two names on one file fail too
 *   3 timing   each attack's coded hit time (combat TIMING.strike steps + counter, raiders CLIP slash / slash2 / thrust, the leader's
 *              shove) equals the clip's measured hand-speed peak ± 2 frames (2/30 s): the hand's world speed sampled at 240 Hz (forward
 *              kinematics of the decoded tracks), the peak searched from the coded start frame to start + 0.7 s
 */
'use strict';
const fs = require('fs'), path = require('path');
const GAME = path.resolve(__dirname, '..'), PUB = path.resolve(GAME, '../app/public');
const MAN = JSON.parse(fs.readFileSync(path.join(PUB, 'assets/manifest.json'), 'utf8'));
const SRC = JSON.parse(fs.readFileSync(path.join(GAME, 'assets.sources.json'), 'utf8'));
const A = process.argv.slice(2), MEASURE = A.includes('--measure');
const log = (...a) => console.error(...a);
const FRAME = 1 / 30, TOL = 2 * FRAME;

/** chapter / scripted poses a character is asked for outside the fight code (grep of chapters/*.js, npc.js) */
const POSES = {
  dhari: ['idle', 'walk', 'run', 'kneel', 'sit', 'ride', 'pull', 'drink', 'talk'],
  mani: ['idle', 'walk', 'kneel', 'lie', 'sit', 'talk'],
  fuhaid: ['idle', 'walk', 'run', 'kneel', 'sit', 'wave', 'talk'],
  moudi: ['idle', 'walk', 'sit', 'talk'],
  jaber: ['idle', 'walk', 'lie', 'aim', 'sit', 'talk'],
  misfer: ['idle', 'walk', 'run', 'sit', 'talk'],
  thamer: ['idle', 'walk', 'standup', 'sit', 'talk'],
  raider: ['idle', 'walk', 'run', 'sit', 'talk'],
  leader: ['idle', 'walk', 'run', 'sit', 'talk'],
};
/** pairs of actions that must never share a clip source (brief "done" point 2, and the splits this round made) */
const APART = [
  ['guard', 'parry'], ['guard', 'block'], ['parry', 'block'], ['getup', 'kneel'], ['counter', 'strike1'], ['recoil', 'hit'],
  ['stagger', 'heavy'], ['dodgeR', 'dodgeL'], ['dodgeR', 'dodgeB'], ['dodgeL', 'dodgeB'], ['situp', 'sit'], ['fall', 'knockdown'],
  ['block', 'hit'], ['recoil', 'block'], ['retreat', 'walk'],
];

(async () => {
  const { createRequire } = require('module'); const req = createRequire(path.join(GAME, 'package.json'));
  const core = await import(req.resolve('@gltf-transform/core')), ext = await import(req.resolve('@gltf-transform/extensions'));
  const mo = await import(req.resolve('meshoptimizer')), THREE = await import(req.resolve('three'));
  await mo.MeshoptDecoder.ready;
  const io = new core.NodeIO().registerExtensions(ext.ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': mo.MeshoptDecoder });
  const combat = await import(path.join(GAME, 'src/systems/combat.js')), raiders = await import(path.join(GAME, 'src/actors/raiders.js'));   // (their timing tables)
  const T = combat.TIMING, items = {};
  const fail = (k, msg) => { (items[k] = items[k] || { pass: true, notes: [] }).pass = false; items[k].notes.push(msg); log('FAIL', k, msg); };
  const ok = (k, msg) => { (items[k] = items[k] || { pass: true, notes: [] }); if (msg) items[k].notes.push(msg); };

  // ---- models
  const models = {};
  async function model(id) {
    if (models[id]) return models[id];
    const doc = await io.read(path.join(PUB, 'assets', MAN.models[id].url));
    const nodes = doc.getRoot().listNodes(), idx = new Map(nodes.map((n, i) => [n, i]));
    const S = nodes.map(n => ({ name: n.getName(), p: n.getParentNode() ? idx.get(n.getParentNode()) : -1, t: n.getTranslation(), r: n.getRotation(), s: n.getScale() }));
    const by = Object.fromEntries(S.map((s, i) => [s.name, i])), clips = {};
    for (const a of doc.getRoot().listAnimations()) clips[a.getName()] = a.listChannels().filter(c => c.getTargetNode()).map(c => ({ i: idx.get(c.getTargetNode()), path: c.getTargetPath(), inp: c.getSampler().getInput().getArray(), out: c.getSampler().getOutput().getArray() }));
    const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
    function world(clip, t, bone) {                      // world position of `bone` at clip time t (forward kinematics of its chain only)
      const chain = []; for (let i = by[bone]; i >= 0; i = S[i].p) chain.unshift(i);
      const L = new Map(chain.map(i => [i, { t: new THREE.Vector3(...S[i].t), r: new THREE.Quaternion(...S[i].r), s: new THREE.Vector3(...S[i].s) }]));
      for (const c of clips[clip]) {
        const l = L.get(c.i); if (!l) continue;
        const inp = c.inp, o = c.out, n = inp.length; let i = 0; while (i < n - 2 && inp[i + 1] <= t) i++;
        const j = Math.min(n - 1, i + 1), u = j === i ? 0 : Math.min(1, Math.max(0, (t - inp[i]) / (inp[j] - inp[i])));
        if (c.path === 'rotation') l.r.copy(qa.set(o[i * 4], o[i * 4 + 1], o[i * 4 + 2], o[i * 4 + 3]).slerp(qb.set(o[j * 4], o[j * 4 + 1], o[j * 4 + 2], o[j * 4 + 3]), u));
        else if (c.path === 'translation') l.t.set(o[i * 3] + (o[j * 3] - o[i * 3]) * u, o[i * 3 + 1] + (o[j * 3 + 1] - o[i * 3 + 1]) * u, o[i * 3 + 2] + (o[j * 3 + 2] - o[i * 3 + 2]) * u);
      }
      const M = new THREE.Matrix4(); for (const i of chain) { const l = L.get(i); M.multiply(new THREE.Matrix4().compose(l.t, l.r, l.s)); }
      return new THREE.Vector3().setFromMatrixPosition(M);
    }
    const dur = name => Math.max(...clips[name].map(c => c.inp[c.inp.length - 1]));
    return (models[id] = { clips, world, dur, nodes: S, names: Object.keys(clips) });
  }
  /** the hand-speed peak of `clip` inside [a, b] (240 Hz, central difference) → { t, v } */
  async function peak(id, clip, a, b, hand = 'RightHand') {
    const m = await model(id); const end = Math.min(b, m.dur(clip)), dt = 1 / 240; let best = { t: a, v: -1 };
    let p0 = m.world(clip, Math.max(0, a - dt), hand);
    let p1 = m.world(clip, a, hand);
    for (let t = a; t <= end; t += dt) {
      const p2 = m.world(clip, Math.min(t + dt, m.dur(clip)), hand), v = p2.distanceTo(p0) / (2 * dt);
      if (v > best.v) best = { t, v };
      p0 = p1; p1 = p2;
    }
    return best;
  }

  // ---- the action → clip tables (kept here, out of the shipped code; every clip is proved to be PLAYED by the file named for it)
  // (the block has no clip since the fix stage: the guard held + humanoid.flinch — Block5 was a boxer's cover-up; 'block' must stay out
  //  of every table, so a clip named block coming back would fail names below as a literal in no table)
  const D = { ready: 'stance', guard: 'guard', parry: 'parry', strike1: T.strike.steps[0].clip, strike2: T.strike.steps[1].clip,
    strike3: T.strike.steps[2].clip, shove: T.technique.shove.clip, guardBreak: T.technique.break.clip, counter: T.strike.counter && T.strike.counter.clip, recoil: 'recoil', hit: 'hit', knockdown: 'down',
    getup: 'getup', dodgeR: 'dodge', dodgeL: 'dodgeL', dodgeB: 'dodgeB', retreat: 'backstep', aim: 'aim', reload: 'reload', walk: 'walk',
    kneel: 'kneel', fall: 'fall', kickWin: 'kick', stab: 'thrust' };
  const R = { ready: 'stance', guard: 'guard', parry: 'parry', strike1: 'slash', strike2: 'slash2', stagger: 'stagger', heavy: 'hit',
    knockdown: 'down', situp: 'situp', sit: 'sit', retreat: 'backstep', walk: 'walk' };
  const RL = { strike3: 'thrust', warcry: 'warcry', shove: 'shove' }, RR = { aim: 'aim' };
  // where each table's clips must appear as a literal ('backstep' / 'walk' are asked for by humanoid.js's locomotion, 'kneel' by the chapters)
  const PLAYS = { dhari: ['src/systems/combat.js', 'src/systems/rifle.js', 'src/actors/player.js', 'src/actors/humanoid.js', 'src/chapters/ch1.js'],
    raider: ['src/actors/raiders.js', 'src/actors/humanoid.js'], leader: ['src/actors/raiders.js', 'src/actors/humanoid.js'] };
  const want = { dhari: new Set(Object.values(D)), raider: new Set([...Object.values(R), ...Object.values(RR)]), leader: new Set([...Object.values(R), ...Object.values(RL)]) };
  for (const [id, files] of Object.entries(PLAYS)) {
    const text = files.map(f => fs.readFileSync(path.join(GAME, f), 'utf8')).join('\n');
    for (const n of want[id]) if (!text.includes(`'${n}'`)) fail('names', `${id}: the table says '${n}' but no code file of ${id} names it (${files.join(', ')})`);
  }
  for (const [id, list] of Object.entries(POSES)) for (const n of list) (want[id] = want[id] || new Set()).add(n);
  // literal names in the fight code (play / playOnce / overlay / overlayOnce / pose / hold-style calls): each must be in some table
  const lit = new Set();
  for (const f of ['src/systems/combat.js', 'src/systems/rifle.js', 'src/actors/player.js', 'src/actors/raiders.js', 'src/actors/wolves.js']) {
    const s = fs.readFileSync(path.join(GAME, f), 'utf8');
    for (const m of s.matchAll(/(?:actor|\ba|Pl|pl0|P)\.(?:play|playOnce|overlay|overlayOnce|pose)\(\s*'([a-zA-Z0-9]+)'/g)) lit.add(m[1]);
  }
  const known = new Set([...Object.values(want).flatMap(s => [...s]), 'torch', 'swing']);   // torch / swing: the procedural arm (humanoid PROC)
  // Build the runtime reaction from the decoded model. A missing donor or lower/upper split fails the name gate.
  const { addShoveRecoil } = await import(path.join(GAME, 'src/actors/humanoid.js'));
  for (const id of ['raider', 'leader']) {
    const { clips, nodes, dur } = await model(id);
    const donors = ['hit', 'backstep'].filter(name => clips[name]).map(name => new THREE.AnimationClip(name, dur(name), clips[name].map(channel => {
      const Track = channel.path === 'rotation' ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack;
      return new Track(nodes[channel.i].name + '.' + channel.path, channel.inp, channel.out);
    })));
    addShoveRecoil(donors, 0.4);
    const recoil = donors.find(clip => clip.name === 'shoveRecoil');
    const track = name => recoil?.tracks.find(t => t.name === name + '.rotation');
    const ankle = track('RightFoot'), hand = track('RightHand');
    if (!ankle || !hand || Math.abs(ankle.times.at(-1) - .4) > .02 || hand.times.at(-1) <= .4) {
      fail('names', `${id}: missing authored foot or hand tracks in the composed shove recoil`);
    } else known.add(recoil.name);
  }
  for (const n of lit) if (!known.has(n)) fail('names', `a literal clip name '${n}' in the fight code is in no action table`);
  // 1 names
  for (const [id, set] of Object.entries(want)) {
    if (!MAN.models[id]) { fail('names', `${id}: not in the manifest`); continue; }
    const have = new Set(MAN.models[id].clips);
    for (const n of set) if (!have.has(n)) fail('names', `${id}: asks for '${n}', the model has no such clip (${[...have].join(' ')})`);
  }
  ok('names', `${Object.entries(want).map(([id, s]) => `${id} ${s.size}`).join(' · ')} names checked`);

  // 2 distinct (by source spec)
  const srcOf = (id, clip) => {
    const m = SRC.models[id]; if (!m) return null;
    if (clip === (m.baseClip || 'walk')) return m.src + '#base';
    const c = m.clips && m.clips[clip]; if (!c) return MAN.models[id] && (MAN.models[id].synth || []).includes(clip) ? 'synth:' + clip : null;
    const o = typeof c === 'string' ? { src: c } : c;
    return [o.src, o.trim ? o.trim.join('-') : '', o.mirror ? 'mirror' : '', o.rotate || ''].join('|');
  };
  const tables = { dhari: D, raider: { ...R, ...RR }, leader: { ...R, ...RL } };
  for (const [id, tab] of Object.entries(tables)) {
    for (const [x, y] of APART) {
      if (!(x in tab) || !(y in tab)) continue;
      const sx = srcOf(id, tab[x]), sy = srcOf(id, tab[y]);
      if (tab[x] === tab[y]) fail('distinct', `${id}: '${x}' and '${y}' both play clip '${tab[x]}'`);
      else if (sx && sx === sy) fail('distinct', `${id}: '${x}' (${tab[x]}) and '${y}' (${tab[y]}) are the same source ${sx}`);
    }
    ok('distinct', `${id}: ${Object.entries(tab).map(([k, v]) => `${k}→${v}`).join(' ')}`);
  }

  // 3 timing
  const attacks = [];
  T.strike.steps.forEach((S, i) => attacks.push({ id: 'dhari', what: `combo ${i + 1}`, clip: S.clip, from: S.from, hit: S.hit }));
  if (T.strike.counter) attacks.push({ id: 'dhari', what: 'counter', clip: T.strike.counter.clip, from: T.strike.counter.from, hit: T.strike.counter.hit });
  attacks.push({ ...T.technique.shove, id: 'dhari', what: 'shove', hand: 'LeftHand' }, { ...T.technique.break, id: 'dhari', what: 'guard break' });
  const C = raiders.CLIP;
  for (const id of ['raider', 'leader']) {
    attacks.push({ id, what: 'slash', clip: 'slash', from: C.slash.from, hit: C.slash.hit });
    attacks.push({ id, what: 'slash2', clip: 'slash2', from: C.slash2.from, hit: C.slash2.hit });
  }
  attacks.push({ id: 'leader', what: 'thrust', clip: 'thrust', from: C.thrust.from, hit: C.thrust.hit });
  if (C.shove) attacks.push({ id: 'leader', what: 'charge shove (left hand)', clip: 'shove', from: C.shove.from, hit: C.shove.hit, hand: 'LeftHand' });
  for (const a of attacks) {
    const m = await model(a.id); if (!m.clips[a.clip]) { fail('timing', `${a.id} ${a.what}: no clip ${a.clip}`); continue; }
    const p = await peak(a.id, a.clip, a.from, a.from + 0.7, a.hand), d = a.hit - p.t;
    const line = `${a.id} ${a.what} (${a.clip}): coded hit ${a.hit.toFixed(3)} s, hand peak ${p.t.toFixed(3)} s @ ${p.v.toFixed(1)} m/s (${(d / FRAME).toFixed(1)} frames)`;
    if (MEASURE) log(line);
    if (Math.abs(d) > TOL + 1e-6) fail('timing', line); else ok('timing', line);
  }
  if (MEASURE) {                                         // contact frames of the non-attack clips (informational)
    for (const [id, clip, a, b, hand] of [['dhari', 'parry', 0, 1.2], ['dhari', 'recoil', 0, 1.2], ['dhari', 'counter', 0.5, 1.6],
      ['dhari', 'kick', 0, 1.4], ['raider', 'stagger', 0, 1.0], ['leader', 'warcry', 0, 2.0], ['leader', 'shove', 0, 1.5, 'LeftHand'], ['dhari', 'dodgeB', 0, 0.85]])
      if ((await model(id)).clips[clip]) { const p = await peak(id, clip, a, b, hand); log(`  ${id} ${clip}: ${hand || 'RightHand'} peak ${p.t.toFixed(3)} s @ ${p.v.toFixed(1)} m/s`); }
  }
  const pass = Object.values(items).every(i => i.pass);
  for (const [k, v] of Object.entries(items)) log(`${v.pass ? 'PASS' : 'FAIL'} ${k}`, v.notes.length > 12 ? v.notes.slice(0, 12).join('\n  ') + '\n  …' : v.notes.join('\n  '));
  console.log(JSON.stringify({ gate: 'anim', pass, items: Object.fromEntries(Object.entries(items).map(([k, v]) => [k, v.pass])) }));
  process.exit(pass ? 0 : 1);
})().catch(e => { console.error(e); console.log(JSON.stringify({ gate: 'anim', pass: false, error: String(e) })); process.exit(1); });
