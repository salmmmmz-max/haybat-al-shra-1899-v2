/**
 * P7-TIMING — the motion half of the audio (a lazy chunk: audio.js installs it at the first unlock and retries a failed fetch, so the
 * boot keeps its size).
 * Events of layers: cue(name, in, at, vol, pan, ref) plays manifest.sounds[name] (game/assets-src/sound-map.json → tools/sound_markers.mjs:
 * {ids, pk (each file's decoded peak delay inside its play window, ms), seg / segs (play window), gain, gk, off (s from the contact), rate,
 * j (±st), g (±dB)}) so that each layer's PEAK lands `in` s from now (+ its off), on the AudioContext clock; a start already past skips into
 * the buffer (4 ms fade-in); a window ends in 15 ms; no immediate repeat of a variant.
 * Contacts → sounds: `anim:contact` {actor, kind, foot, clip, layer, in} (humanoid.js / animal.js / the camel solver / player.js /
 * raiders.js announce each contact a little ahead, `in` real s) and the hero's player:step play the sound-map events on the contact:
 * every foot plant, camel pad and wolf paw, the whooshes (a blow's hand-speed peak), the falls (the hips impact), the kick, the stab, the
 * shove, the bite (jaw closure), the bark (jaw opening), the camel's kneel / rise, the mount (the saddle), the dismount (the landing),
 * the yielded blade's landing. Two contacts of one kind on one actor within 80 ms are one sound (a pace couplet; P9: a camel's pads come
 * merged by her solver, which sees when each pad is back on the sand — `merged` contacts make no sound); the others' contacts
 * beyond HEAR m (or of a hidden actor) are not heard (≤ 4 new steps a frame). The fight / wolf / gun events keep what the fight decides
 * (hit, block, parry, hurt — ONE hurt grunt of Dhari's per blow —, cues, the gun's report d / 343 s after its flash, the whiz and the sand
 * impact with the ball).
 *   installMotion(G, K)   K = audio.js internals { fx, now, buffer, meta, MIX, spatial, slot, route, rnd, live, stats, ctx, budget, A,
 *   HEAR, BALL } — it sets K.pre / K.post (audio.sfx): a gun's report `at` lags its flash by d / 343 s; a bellow `at` a camel: a hero camel
 *   raises its head and opens its jaw for the bellow's length (anim:bellow), a crowd camel (no jaw) is heard only beyond 25 m from the
 *   camera; a whiz with a delay lands its peak with the ball
 */
const NOSM = {};
export function installMotion(G, K) {
  const { fx, now, buffer, meta, MIX, spatial, slot, route, rnd, stats } = K;
  // ---- events of layers (see the header)
  const SM = () => (G.assets.manifest && G.assets.manifest.sounds) || NOSM, lastL = new WeakMap();   // layer → its last variant
  const impactDuck = new WeakMap();
  const isWhoosh = cue => cue === 'swing.sword' || cue === 'swing.heavy';
  let traceCue = '', traceN = 0, traceWho = '', curActor = null, curClip = '', curCue = '', curK = '', curAt = 0;   // (curK / curAt: the contact's merge key and time)
  /** play event `name` so that each layer's peak lands `inS` s from now (+ the layer's off) */
  function cue(name, inS = 0, at = null, vol = 1, pan = 0, ref = 14) {
    if (!K.live()) return;
    const e = SM()[name]; if (!e) return;
    if (K.A.trace) { traceCue = name; traceN++; }
    curCue = name;
    // A same-tick hand marker may arrive after the fight resolved the contact.
    const duck = curActor && isWhoosh(name) && impactDuck.get(curActor);
    if (duck && now() + inS - duck.t < 0.05) vol *= duck.gain;
    for (let i = 0; i < e.L.length; i++) layer(e.L[i], inS, at, vol, pan, ref, i);
  }
  function layer(L, inS, at, vol, pan, ref, li) {
    const n = L.ids.length; if (!n) return;
    let k = n > 1 ? Math.floor(rnd() * n) : 0; const last = lastL.get(L);
    if (n > 1 && k === last) k = (k + 1 + Math.floor(rnd() * (n - 1))) % n;
    let buf = null; for (let i = 0; i < n && !buf; i++) { const j = (k + i) % n; buf = buffer(L.ids[j]); if (buf) k = j; }
    if (!buf) { stats.missing++; return; }
    lastL.set(L, k);
    const m = meta(L.ids[k]), cat = (m && m.cat) || 'foley', mx = MIX[cat] || MIX.foley, s = spatial(at, pan, ref);
    const walking = /^step\.(sand|soft|gravel)$/.test(curCue);
    const v = (walking ? 0.7 : 1) * vol * (L.gain === undefined ? 1 : L.gain) * (L.gk ? L.gk[k] : 1) * mx[0] * s.gain * Math.pow(10, (rnd() * 2 - 1) * K.gainJitter(cat, L.g) / 20);
    if (v < 0.003) return;
    const rate = Math.pow(2, ((L.rate ? 12 * Math.log2(L.rate) : 0) + (rnd() * 2 - 1) * K.pitchJitter(cat, L.j)) / 12);
    const seg = L.segs ? L.segs[k] : L.seg, a = seg ? seg[0] : 0, b = seg ? Math.min(seg[1], buf.duration) : buf.duration;
    const t0 = now(); let start = t0 + Math.max(0, inS) + (L.off || 0) - (L.pk ? L.pk[k] : 0) / 1000 / rate, skip = 0;
    // a contact announced ahead keeps its peak on time by skipping into the buffer; an impact decided this tick (inS 0) keeps its attack
    // (P9: the skip keeps the 5 ms before the peak — a contact announced on its own frame lands its peak ≤ 5 ms late, transient whole)
    if (start < t0) { if (inS > 0) skip = Math.min((t0 - start) * rate, Math.max(0, (L.pk ? L.pk[k] : 0) / 1000 - 0.005)); start = t0; }
    // A wolf can leave after its last update, in the same JS tick as its next pad
    // was announced. Keep one render quantum cancellable even for an immediate attack.
    if (curCue === 'pad.wolf' && inS > 0) start = Math.max(start, t0 + 128 / K.ctx.sampleRate);
    if (a + skip >= b - 0.01) return;
    const vs = slot(start); if (!vs) { stats.dropped++; return; }
    const ctx = K.ctx, src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
    const g = ctx.createGain();
    if (walking) {
      const tone = ctx.createBiquadFilter();
      tone.type = 'highshelf'; tone.frequency.value = 2200; tone.gain.value = -6;
      src.connect(tone); tone.connect(g);
    } else src.connect(g);
    const end = start + (b - a - skip) / rate;
    if (skip > 0 || a > 0) { g.gain.setValueAtTime(0, start); g.gain.linearRampToValueAtTime(v, start + 0.004); } else g.gain.value = v;
    if (seg) { g.gain.setValueAtTime(v, Math.max(start + 0.005, end - 0.015)); g.gain.linearRampToValueAtTime(0, end); }   // a window ends in 15 ms
    route(vs, src, g, v, s.pan, cat, mx, null, start);
    pend(src, g, v, start, seg ? end : 0);
    if (K.A.trace) { src.hsCue = traceCue; src.hsN = traceN; src.hsL = li; src.hsOff = L.off || 0; src.hsWho = traceWho; }   // (tools/check_sync.cjs)
    src.start(start, a + skip, b - a - skip);
  }
  K.cue = cue;
  // the sounds of announced contacts (a ring): anim:cancel stops those not yet started; a whoosh is softened under its impact
  const PEND = []; for (let i = 0; i < 32; i++) PEND.push({ a: null, clip: '', src: null, g: null, v: 0, t: 0, e: 0, w: false, k: '', at: 0 });
  let pendI = 0;
  function pend(src, g, v, t, e) {
    const whoosh = isWhoosh(curCue);
    if (!curActor || (!whoosh && t <= now() + 1e-3)) return;
    const p = PEND[pendI]; pendI = (pendI + 1) % PEND.length;
    p.a = curActor; p.clip = curClip; p.src = src; p.g = g; p.v = v; p.t = t; p.e = e;
    p.w = whoosh; p.k = curK; p.at = curAt;
  }
  const setCur = (a, c) => { curActor = a; curClip = c; }, setWho = w => { traceWho = w; };
  /** anim:cancel {actor, clip}: the sounds of an announced contact that did not happen, not yet started, never play (the ridden camel's
   *  pads are the hero's) */
  function cancel(e) {
    const t = now(), pl = G.actors && G.actors.player, a = pl && pl.mounted && e.actor === pl.mounted && pl.actor ? pl.actor : null;
    for (let i = 0; i < PEND.length; i++) {
      const p = PEND[i]; if (!((p.a === e.actor || (a && p.a === a)) && p.clip === e.clip && p.t > t + 1e-3)) continue;
      try { p.src.stop(); } catch { /* not started */ }
      // (a contact re-announced right after — a wolf's paw under its new gait — is not merged into the one that never sounded)
      const r = lastC.get(p.a); if (r && p.k && r[p.k] === p.at) r[p.k] = -9;
      p.a = null;
    }
  }
  /** a blow lands: the striker's whoosh peaking now is masked by the impact (k × its gain) — the two never stack into the limiter; only the
   *  whoosh layers (not his effort grunt, not his steps), and a windowed layer keeps its 15 ms end fade */
  function soften(actor, k) {
    if (!actor) return;
    const t = now();
    let duck = impactDuck.get(actor);
    if (!duck) { duck = {}; impactDuck.set(actor, duck); }
    duck.t = t; duck.gain = k;
    for (let i = 0; i < PEND.length; i++) {
      const p = PEND[i]; if (p.a !== actor || !p.w || Math.abs(p.t - t) >= 0.12 || !p.g || (p.e && p.e <= t)) continue;
      const gn = p.g.gain; gn.cancelScheduledValues(t); gn.setTargetAtTime(p.v * k, t, 0.008);
      if (p.e > t + 0.02) { gn.setValueAtTime(p.v * k, Math.max(t + 0.01, p.e - 0.015)); gn.linearRampToValueAtTime(0, p.e); }
    }
  }
  G.events.on('anim:cancel', cancel);
  const on = (name, fn) => G.events.on(name, e => { try { fn(e || {}); } catch (err) { console.warn('[audio]', name, err); } });
  const foe = e => (e && e.foe && e.foe.pos ? e.foe.pos : null), atE = e => (e && e.x !== undefined ? e : null);
  const foeActor = e => e.foe?.actor || e.foe || null;
  function voiceCue(name, actor, inS = 0, at = null, volume = 1, rank = 1, gap = 0.85) {
    return K.vocal(actor, rank, gap, () => cue(name, inS, at, volume));
  }
  function voiceFx(id, actor, volume = 1, at = null, rank = 1, gap = 0.85, delay = 0) {
    return K.vocal(actor, rank, gap, () => fx(id, volume, at, 1, 0, 14, delay ? now() + delay : 0));
  }
  const gunLag = at => { const c = G.camera.position; return Math.hypot(at.x - c.x, at.z - c.z) / 343; };   // the report reaches the camera
  let bellowCamel = null;
  K.pre = (base, o) => {
    const v = o.volume === undefined ? 1 : o.volume;
    if (base === 'sfx_musket' && o.at) { cue('gun.report', gunLag(o.at), o.at, v); return true; }
    if (base === 'sfx_whiz' && o.delay) { cue('gun.whiz', o.delay, o.at || null, v); return true; }
    bellowCamel = null;
    if (base !== 'sfx_camel_bellow' || !o.at) return false;
    const cm = G.actors && G.actors.camels && G.actors.camels.all; if (!cm) return false;
    let best = null, bd = 4; for (let i = 0; i < cm.length; i++) { const c = cm[i]; if (!c.root || !c.root.visible) continue; const d = Math.hypot(c.pos.x - o.at.x, c.pos.z - o.at.z); if (d < bd) { bd = d; best = c; } }
    if (!best) return false;
    if (best.hero) { bellowCamel = best; return false; }
    const p = G.camera.position; return Math.hypot(best.pos.x - p.x, best.pos.z - p.z) <= 25;
  };
  K.post = (base, o, m) => { if (bellowCamel && base === 'sfx_camel_bellow') { G.events.emit('anim:bellow', { camel: bellowCamel, dur: (m && m.dur ? m.dur : 1.2) / (o.rate || 1) }); bellowCamel = null; } };
  let combo = 0, swingCombo = 1, shoveAt = -9, hurtAt = -9;
  /** Dhari's hurt grunt: ONE per blow (combat:hit, combat:knockdown, player:knockdown and a bite can all name the same blow) */
  function hurt() { if (G.time.now - hurtAt < 0.3) return false; hurtAt = G.time.now; return true; }
  const lastC = new WeakMap(), _cp = { x: 0, z: 0 };                       // actor → { foot, pad, … : the last contact's time }
  /** two contacts of one kind on one actor within 80 ms are one sound (a pace couplet, both feet placed at once) */
  function fresh(actor, kind, at) {
    if (!actor) return true;
    let r = lastC.get(actor); if (!r) lastC.set(actor, r = { foot: -9, pad: -9, fall: -9, swing: -9, other: -9 });
    const k = kind === 'step' || kind === 'plant' ? 'foot' : kind === 'pad' || kind === 'fall' || kind === 'swing' ? kind : 'other';
    if (Math.abs(at - r[k]) < 0.08) return false;
    r[k] = at; curK = k; curAt = at; return true;
  }
  /** the hero's foot (or his camel's pad): player:step {foot, surface, run, camel, plant, clip, in} */
  function heroStep(e) {
    setWho('hero'); setCur(G.actors.player.actor, e.camel ? 'pad' : e.clip); try { heroStep0(e); } finally { setCur(null, ''); curK = ''; }
  }
  function groundStep(surface, run) {
    if (surface === 'gravel') return run && SM()['step.gravel_run'] ? 'step.gravel_run' : 'step.gravel';
    if (surface === 'soft') return run && SM()['step.soft_run'] ? 'step.soft_run' : 'step.soft';
    return run ? 'step.run' : 'step.sand';
  }
  function camelPad(run, surface, inS, at, volume, pan, ref) {
    cue(run ? 'pad.camel_run' : 'pad.camel', inS, at, volume, pan, ref);
    // Only the loose stones after the contact. The pad itself still carries the camel's weight.
    if (surface === 'gravel') cue('pad.gravel', inS, at, volume, pan, ref);
  }
  function heroStep0(e) {
    if (e.merged) return;                                                     // (P9: the second pad of her couplet: the first pad's sound)
    if (!fresh(G.actors.player.actor, e.camel ? 'pad' : 'step', G.time.now + (e.in || 0))) return;
    const pan = e.foot === 'L' || e.foot === 'LF' || e.foot === 'LH' ? -0.08 : 0.08, inS = e.in || 0;
    if (e.camel) { camelPad(e.run, e.surface, inS, null, e.run ? 1 : 0.85, pan); return; }
    const s = e.surface, w = e.run ? 1 : 0.8;
    const onSand = s !== 'soft' && s !== 'gravel';
    const sound = e.plant && onSand ? (/^dodge/.test(e.clip) ? 'step.run' : 'step.plant') : groundStep(s, e.run);
    cue(sound, inS, null, w, pan);
  }
  function onContact(e) { setCur(e.actor, e.clip); try { onContact0(e); } finally { setCur(null, ''); curK = ''; } }
  function onContact0(e) {
    const AC = G.actors, pl = AC && AC.player, a = e.actor, hero = !!pl && a === pl.actor, ridden = !!pl && !!pl.mounted && a === pl.mounted;
    if (hero && (e.kind === 'step' || e.kind === 'plant')) return;            // (player:step carries them: heroStep)
    if (ridden && e.kind === 'pad') return;
    if (!hero && a && a.root && !a.root.visible) return;                     // (a hidden actor makes no sound: the old walkers skipped them)
    // Tack is independent of footfalls, including a fore/hind pair merged into one pad sound.
    // A story bell carries across the crest where ordinary footsteps become inaudible.
    if (e.kind === 'saddleRoll' || e.kind === 'bellSwing') {
      setWho(a.id);
      if (e.kind === 'saddleRoll') { if (ridden) cue('saddle.stride', 0, null, 1); }
      else cue('bell.stride', 0, a.pos, ridden ? 0.38 : 0.78, 0, 29);
      return;
    }
    if (e.merged || !fresh(a, e.kind, e.at)) return;                         // (P9: a camel's couplet comes merged by her solver)
    const inS = e.in || 0;
    setWho(hero ? 'hero' : (a && (a.id || (a.root && a.root.name))) || '');
    if (hero) {
      switch (e.kind) {
        case 'swing': {
          if (e.clip === 'torch') { const it = pl.item; if (it === 'torch') cue('swing.torch', inS, null, 0.9); else if (it === 'staff') cue('swing.staff', inS, null, 0.9); return; }
          if (e.layer === 'overlay') { if (e.clip === 'thrust') cue('stab', inS); return; }                    // the jambiya from his back
          if (!(G.sys.combat && G.sys.combat.active)) return;
          cue(e.clip === 'counter' || (e.clip === 'thrust' && swingCombo >= 3) ? 'swing.heavy' : 'swing.sword', inS, null, 0.9);
          if (swingCombo >= 2 || (combo++ & 1)) voiceCue('effort.dhari', a, inS, null, 0.6);
          return;
        }
        case 'fall': cue('fall.body', inS); return;
        case 'kick': cue('kick', inS); return;
        case 'handle': cue('aim', inS); return;
        case 'reload': cue('reload.step', inS); return;
        case 'swallow': cue(G.sys.world?.progress?.sip === 'half' ? 'drink.sip' : 'drink.swallow', inS); return;
        case 'mount': cue('saddle', inS); return;
        case 'land': cue('land', inS); return;
        default: return;
      }
    }
    // the others: distance-panned, culled beyond HEAR m, ≤ 4 new steps a frame
    const c = G.camera.position; if (Math.hypot(e.x - c.x, e.z - c.z) > K.HEAR) return;
    _cp.x = e.x; _cp.z = e.z;
    switch (e.kind) {
      case 'breath': {
        // The follow camera trails Dhari by several metres. Use the nearer listener for this quiet breath.
        const listener = pl?.pos || c;
        const near = Math.min(Math.hypot(e.x - c.x, e.z - c.z), Math.hypot(e.x - listener.x, e.z - listener.z));
        if (near < 5 && !G.sys.combat?.active) {
          const volume = 0.5 / (1 + Math.pow(near / 2, 1.5));
          K.vocal(a, 0, 8, () => cue('camel.breath', inS, null, volume, spatial(_cp, 0, 2).pan));
        }
        return;
      }
      case 'step': {
        if (K.budget.n-- > 0) {
          const run = e.clip === 'run', surface = G.world.terrain?.surfaceAt?.(e.x, e.z);
          cue(groundStep(surface, run), inS, _cp, run ? 0.8 : 0.68, 0, 5);
        }
        return;
      }
      case 'plant': {
        const surface = G.world.terrain?.surfaceAt?.(e.x, e.z);
        cue(surface === 'soft' || surface === 'gravel' ? groundStep(surface, false) : 'step.plant', inS, _cp, 0.72, 0, 5);
        return;
      }
      case 'pad':
        if (K.budget.n-- <= 0) return;
        if (e.model === 'wolf') cue('pad.wolf', inS, _cp, 0.8, 0, 6);
        else { const g = a && a.gait; camelPad(g === 'pace' || g === 'gallop', G.world.terrain.surfaceAt(e.x, e.z), inS, _cp, 0.85, 0, 7); }
        return;
      case 'swing':
        if (G.sys.combat?.active && e.layer === 'base') {
          cue('swing.sword', inS, _cp);
          voiceCue('effort.raider.blow', a, inS, _cp, 0.9, 1, 0.95);
        }
        return;
      case 'shove': {                                                     // the leader's shoulder lands (a charge still on course: not dodged)
        const R = AC.raiders && AC.raiders.all, F = R && R.find(f => f.actor === a), cb = G.sys.combat;
        if (F && F.charge && !F.charge.done && cb && cb.player && cb.player.state !== 'dodge' && Math.hypot(F.pos.x - pl.pos.x, F.pos.z - pl.pos.z) < 2.6) { shoveAt = G.time.now; cue('shove', inS); }
        return;
      }
      case 'fall': cue('fall.body', inS, _cp); return;
      case 'drop': cue('drop', inS, _cp, 0.9); return;
      case 'bark': voiceCue('bark', a, inS, _cp, 0.9, 2, 0.4); return;
      case 'bite': cue('bite', inS, _cp); return;
      case 'groan': case 'grunt': voiceCue('camel.groan', a, inS, _cp, ridden ? 0.8 : 0.7, 2, 0.8); return;
      case 'knee': case 'hind': cue('camel.knee', inS, _cp, 0.9); return;
      case 'push': cue('camel.push', inS, _cp, 0.8); return;
      default: return;
    }
  }

  // P7-TIMING: the motion sounds come from the contacts (onContact / heroStep); the events below keep what the fight decides, the voices
  // and the cues. The torch's swing, the mount's saddle and grunt, the dismount's landing and every fall moved to their contacts.
  on('anim:contact', onContact);
  on('player:step', heroStep);
  on('player:knockdown', () => { if (hurt()) voiceFx('sfx_hurt_dhari', null, 0.6, null, 3, 0.28); });   // (the fall: its hips impact)
  // the snarl only over the hero wolf's snarl (its jaw opens while it plays: animal.js) — a feint cowers, the bark is the lunge's jaw
  on('wolf:telegraph', e => { if (e.wolf && e.wolf.full) voiceCue('snarl', e.wolf, 0, atE(e), 0.8, 1, 1.6); });
  on('wolf:repelled', e => { voiceCue('yelp', e.wolf, 0, atE(e), 0.8, 3, 0.4); if (!e.kick && G.actors.player && G.actors.player.item === 'staff') cue('staff.hit', 0, atE(e)); });   // (no torch: one whoosh a swing)
  on('wolf:bite', e => { if (e.target !== 'player') fx('sfx_calf', 0.8, atE(e)); else if (hurt()) voiceFx('sfx_hurt_dhari', null, 0.8, null, 3, 0.28); });   // (the snap: the jaw's closing)
  let struggle = null;
  function endStruggle() {
    if (!struggle) return;
    const { src, gain, voice } = struggle;
    struggle = null;
    if (voice.src !== src) return;  // the mix already stole this voice
    const t = now();
    gain.gain.cancelScheduledValues(t);
    gain.gain.setTargetAtTime(0, t, 0.008);
    src.stop(t + 0.04);
  }
  on('wolf:grapple', pin => {
    endStruggle();
    if (!K.live()) return;
    const layer = SM()['grapple.loop']?.L[0];
    if (!pin.wolf || !layer?.seg) { fx('sfx_wolf_close', 0.82, atE(pin)); return; }
    const buf = buffer(layer.ids[0]);
    if (!buf) { stats.missing++; return; }
    const t = now(), voice = slot(t);
    if (!voice) { stats.dropped++; return; }
    const src = K.ctx.createBufferSource(), gain = K.ctx.createGain();
    const mx = MIX.creature, place = spatial(atE(pin), 0, 14), level = layer.gain * mx[0] * place.gain;
    src.buffer = buf; src.loop = true;
    [src.loopStart, src.loopEnd] = layer.seg;
    src.playbackRate.value = Math.pow(2, (rnd() * 2 - 1) * layer.j / 12);
    src.connect(gain); gain.gain.value = level;
    route(voice, src, gain, level, place.pan, 'creature', mx, null, t);
    gain.gain.setTargetAtTime(level * 0.72, t + 0.18, 0.12);  // leave room for the QTE glint after first contact
    struggle = { pin, src, gain, voice, level };
    src.start(t);  // play the initial contact once, then sustain the growl until release
  });
  on('wolf:release', pin => { if (struggle?.pin === pin) endStruggle(); });
  on('pause', e => {
    if (!struggle || struggle.voice.src !== struggle.src) return;
    const param = struggle.gain.gain, t = now();
    param.cancelScheduledValues(t);
    param.setTargetAtTime(e.paused ? 0 : struggle.level * 0.72, t, 0.008);
  });
  on('wolf:driven', e => voiceCue('yelp', e.wolf, 0, atE(e), 0.9, 3, 0.4));
  // A normal wind-up / feint is read from its movement; reserve a vocal warning for the leader's charge.
  on('combat:shout', e => voiceCue('warcry.mouth', foeActor(e), 0, foe(e), 1, 2, 1.4));
  // the whooshes ride the blows' hand-speed peaks (their contacts); combat:swing only says which blow of the combo it is
  on('combat:swing', e => { swingCombo = e.combo || 1; });
  function groundedFoot(e) {
    if (!fresh(e.actor, 'plant', G.time.now)) return;
    const surface = G.world.terrain.surfaceAt(e.x, e.z);
    setWho(e.actor === G.actors.player.actor ? 'hero' : e.actor.root.name);
    // These short, dry takes are recordings of feet on sand, played near their original pace.
    cue(surface === 'gravel' ? 'step.gravel' : 'step.brace', 0, e, 0.58, 0, 5);
    curK = '';
  }
  on('combat:stepPlant', groundedFoot);
  on('combat:ringPoint', groundedFoot);
  // The new shove's animation marker does not promise a hit. Only confirmed
  // contact earns this body cue, and a broken raised guard uses metal instead.
  on('combat:technique', e => {
    if (e.phase !== 'hit' || !e.foe) return;
    setWho(e.foe.id);
    soften(G.actors.player.actor, .4);
    cue(e.kind === 'shove' ? 'shove' : e.guarded ? 'clash' : 'hit.counter', 0, foe(e), .82);
    if (!e.guarded) voiceCue('hurt.raider', foeActor(e), 0, foe(e), .8, 3, .28);
  });
  on('combat:bump', e => {
    setWho(e.other.id);
    cue('hit.body', 0, e.other.pos, 0.35);
  });
  on('combat:hit', e => {
    setWho(e.on === 'player' ? 'hero' : (e.foe && e.foe.id) || '');
    const striker = e.on === 'player' ? e.foe && e.foe.actor : G.actors.player && G.actors.player.actor; if (striker) soften(striker, 0.45);   // (the impact masks the whoosh)
    if (e.kind === 'block') { cue('block', 0, e.on === 'player' ? null : foe(e)); return; }
    if (e.on === 'player' && e.foe && e.foe.pattern === 'charge') { if (G.time.now - shoveAt > 0.25) cue('shove'); if (hurt()) voiceFx('sfx_hurt_dhari', null, 0.9, null, 3, 0.28, 0.03); return; }   // the leader's shoulder (its contact): no blade
    // Leave headroom for the hurt voice that follows the impact.
    cue(e.kind === 'counter' ? 'hit.counter' : 'hit.body', 0, e.on === 'player' ? null : foe(e), 0.82);
    if (e.on === 'player') { if (hurt()) voiceCue('hurt.dhari', null, 0, null, 1, 3, 0.28); }
    else voiceCue('hurt.raider', foeActor(e), 0, foe(e), 1, 3, 0.28);   // (just after the blow's transient)
  });
  on('combat:parry', e => { soften(e.foe?.actor, 0.3); cue('clash', 0, foe(e)); });                        // the catch shows on this frame (combat TIMING.anim.parry)
  on('combat:riposte', () => fx('sfx_cue_counter', 0.9));
  on('combat:dodge', () => fx('sfx_dodge', 0.9));                          // the robe at the start; the foot at its plant (player:step)
  on('combat:evade', e => cue('evade', 0, null, e.perfect ? 1 : 0.7));
  on('combat:qte', e => { if (e.glint) fx('sfx_cue_glint', 1); });         // (the kick / the stab: their contacts)
  on('combat:down', e => voiceFx('sfx_groan', foeActor(e), 0.9, foe(e), 2, 1));                    // (the fall itself: the hips impact)
  on('combat:yield', e => voiceFx('sfx_groan', foeActor(e), 0.7, foe(e), 2, 1));                   // (the blade: its landing — raiders.js drops it)
  on('combat:knockdown', () => { if (hurt()) voiceFx('sfx_hurt_dhari', null, 0.6, null, 3, 0.28); });
  // The story continuation sets the flash after the preceding draw. Wait until
  // the next frame has actually submitted it, including on a slow renderer.
  on('rifle:fire', () => {
    const scope = G.scope;
    G.events.once('frame:presented', () => { if (!scope?.closed) cue('gun.fire'); });
  });
  on('raider:fire', e => {                                                 // the report lags the flash by d / 343, the ball whizzes as it arrives
    const at = atE(e); cue('gun.report', at ? gunLag(at) : 0, at);
    if (at && e.tx !== undefined) cue('gun.whiz', Math.hypot(e.tx - e.x, e.tz - e.z) / K.BALL, null, 0.8);
  });
  on('shot:impact', e => cue('gun.impact', e.sx !== undefined ? Math.hypot(e.x - e.sx, e.z - e.sz) / K.BALL : 0, atE(e), 0.9, 0, 9));
}
