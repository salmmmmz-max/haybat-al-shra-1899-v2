#!/usr/bin/env node
/** Reproducible review of the actual game mixer and its replacement palette.
 * Build both checkouts with tools/build.mjs --dev --harness first. This tool never builds.
 *   node tools/audio-overhaul-check.cjs --before-game .cache/audio-overhaul/before/game
 *   node tools/audio-overhaul-check.cjs --before-only --scenes walk,ride,combat
 *   node tools/audio-overhaul-check.cjs --after-only --events
 * --events records the event bench only; --scenes LIST records those game scenes only;
 * --stream records the real HTMLAudioElement path only. With none, run all three.
 * Browser overrides: HS_PLAYWRIGHT, HS_CHROMIUM_EXECUTABLE, HS_CHROMIUM_ARGS (JSON array).
 * Audio is never loudness-normalized between versions. Signal gates prove routing,
 * activity and headroom, not naturalness, material identity or subjective quality.
 */
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const E = require('./check_audio.cjs'), L = require('./audiolib.cjs');
const argv = process.argv.slice(2), has = k => argv.includes('--' + k);
const opt = (k, fallback) => { const i = argv.indexOf('--' + k); return i < 0 ? fallback : argv[i + 1]; };
const GAME = path.resolve(opt('game', E.GAME));
const BEFORE = path.resolve(opt('before-game', path.join(GAME, '.cache/audio-overhaul/before/game')));
const OUT = path.resolve(opt('out', path.join(GAME, '.cache/audio-overhaul/review')));
const SCENES = ['walk', 'ride', 'combat', 'staff', 'torch'];
const selected = opt('scenes', '').split(',').filter(Boolean);
if (selected.some(s => !SCENES.includes(s))) throw Error('Unknown scene: ' + selected.join(','));
const only = has('events') || has('stream') || selected.length;
const versions = has('before-only') ? [['before', BEFORE]] : has('after-only') ? [['after', GAME]] : [['before', BEFORE], ['after', GAME]];
const log = (...v) => console.error('[audio-overhaul]', ...v);
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const json = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
function pageErrors(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' || (m.type() === 'warning' && /\[audio\]/.test(m.text()))) errors.push(m.text().slice(0, 400)); });
  return errors;
}

function inventory(game) {
  const dir = path.resolve(game, '../app/public/assets'), man = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json')));
  return { manifestSha256: sha(fs.readFileSync(path.join(dir, 'manifest.json'))), sourcesSha256: sha(fs.readFileSync(path.join(game, 'assets.sources.json'))),
    audioCodeSha256: sha(Buffer.concat(['audio.js', 'motion.js'].map(name => fs.readFileSync(path.join(game, 'src/audio', name))))),
    harnessSha256: fs.existsSync(path.join(game, '.cache/harness/harness.js')) ? sha(fs.readFileSync(path.join(game, '.cache/harness/harness.js'))) : null,
    files: Object.entries(man.audio).map(([id, m]) => { const b = fs.readFileSync(path.join(dir, m.url)); return { id, category: m.cat, type: m.type, bytes: b.length, sha256: sha(b) }; }) };
}
function saveTake(name, pcm) {
  const wav = path.join(OUT, name + '.wav'), mp3 = path.join(OUT, name + '.mp3');
  L.writeWav(wav, pcm.data, pcm.sr);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-codec:a', 'libmp3lame', '-b:a', '128k', mp3]);
  return { wav: path.basename(wav), mp3: path.basename(mp3), seconds: pcm.data[0].length / pcm.sr, ...L.loudness(pcm) };
}
function joinTakes(takes, gap = 0.25) {
  const sr = 44100, pause = Math.round(gap * sr), n = takes.reduce((v, p) => v + p.data[0].length + pause, 0);
  const data = [new Float32Array(n), new Float32Array(n)]; let at = 0;
  for (const p of takes) { for (let c = 0; c < 2; c++) data[c].set(p.data[c] || p.data[0], at); at += p.data[0].length + pause; }
  return { sr, ch: 2, data };
}
function fromChannels(channels, sr) {
  return { sr, ch: channels.length, data: channels.map(s => { const b = Buffer.from(s, 'base64'); return Float32Array.from(new Int16Array(b.buffer, b.byteOffset, b.length / 2), n => n / 32767); }) };
}

// Executed before the game creates its AudioContext. Native offline time advances
// between game ticks; nodes really render before onended frees/disconnects them.
function installOffline() {
  const SR = 44100, Native = window.OfflineAudioContext;
  window.__reviewIds = new WeakMap(); window.__reviewDecoding = []; window.__reviewVoices = [];
  const decode = BaseAudioContext.prototype.decodeAudioData;
  const ids = new WeakMap();
  BaseAudioContext.prototype.decodeAudioData = function (raw, ok, bad) {
    const id = window.__reviewIds.get(raw);
    const p = decode.call(this, raw, b => { if (id) ids.set(b, id); if (ok) ok(b); }, bad);
    const done = p.then(b => { if (id) ids.set(b, id); return b; }); window.__reviewDecoding.push(done); return done;
  };
  const start = AudioBufferSourceNode.prototype.start, stop = AudioBufferSourceNode.prototype.stop;
  AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0, duration) {
    if (this.context === window.__reviewContext) {
      const record = { cue: this.hsCue || null, id: ids.get(this.buffer) || null, actor: this.hsWho || null, at: when || this.context.currentTime, offset, duration: duration ?? null, loop: this.loop, rate: this.playbackRate.value };
      this.__reviewRecord = record; window.__reviewVoices.push(record);
    }
    return duration === undefined ? start.call(this, when, offset) : start.call(this, when, offset, duration);
  };
  AudioBufferSourceNode.prototype.stop = function (when) { if (this.__reviewRecord) this.__reviewRecord.stop = when === undefined ? this.context.currentTime : when; return stop.apply(this, arguments); };
  window.AudioContext = function () {
    const C = window.__reviewContext = new Native(2, SR * 75, SR);
    C.pauseAt = C.suspend.bind(C); C.proceed = C.resume.bind(C);
    Object.defineProperty(C, 'state', { get: () => 'running' });
    C.resume = C.suspend = () => Promise.resolve(); return C;
  };
  window.webkitAudioContext = window.AudioContext;
}

async function runGameScene(scene) {
  const G = window.__harness.G, C = window.__reviewContext, DT = 1 / 60;
  const pl = G.actors.player, cam = G.actors.cam, CM = G.actors.camels, W = G.actors.wolves, R = G.actors.raiders, fight = G.sys.combat;
  const segments = [], events = []; let ticks = 0, maxReduction = 0, encounter = null;
  const emit = G.events.emit.bind(G.events);
  G.events.emit = (name, e) => {
    if (/^(player:step|anim:contact|wolf:|combat:|rifle:|raider:)/.test(name)) events.push({ name, at: C.currentTime, kind: e?.kind || null, cue: e?.clip || null, surface: e?.surface || null, run: !!e?.run, camel: !!e?.camel, kick: !!e?.kick });
    return emit(name, e);
  };
  G.loop.stop(); G.loop.render = false; G.state.mode = 'play'; G.state.fastText = false; G.sys.juice.enabled = true;
  G.vrng = G.rng.fork('audio-review:' + scene);
  G.audio.trace = true; G.audio.setVolumes({ master: 0.9, music: 0.7, sfx: 1, voice: 1 });
  G.audio.ambience({ wind: 0, storm: 0, fire: 0, night: 0, rain: 0 }); G.audio.music(null, { fade: 0 });
  await G.audio.installMotion();
  while (window.__reviewDecoding.length) await Promise.allSettled(window.__reviewDecoding.splice(0));
  const firstPause = C.pauseAt(DT), rendering = C.startRendering(); await firstPause;
  async function tick(n = 1) {
    for (let k = 0; k < n; k++) {
      if (++ticks > 73 * 60) throw Error('Scene exceeded its bounded audio window');
      G.loop.tick(DT); for (let i = 0; i < 8; i++) await null;
      if (ticks > 90) maxReduction = Math.min(maxReduction, G.audio.gr);
      const paused = C.pauseAt((ticks + 1) * DT); await C.proceed(); await paused;
    }
  }
  const idle = () => G.input.feed({ move: { x: 0, y: 0 }, hold: [], press: [] });
  const mark = label => segments.push({ label, at: C.currentTime });
  const drive = async (seconds, move, hold = []) => { for (let k = 0; k < Math.round(seconds * 60); k++) { G.input.feed({ move, hold, press: [] }); await tick(); } };
  const until = async (fn, seconds, input) => { for (let k = 0; k < seconds * 60; k++) { if (fn()) return true; input?.(); await tick(); } return !!fn(); };
  async function fresh(item = null) {
    if (fight.active) fight.active.end(); fight.onBeatEnd(); W.clear(); R.clear();
    if (pl.mounted) pl.onLevelUnload();
    G.sys.juice.reset(); G.state.flags.jambiya = false; pl.spawn(0, 4, Math.PI); pl.setScripted(false); pl.equip(item); cam.yaw = Math.PI; cam.snap(); idle(); await tick(30);
  }
  await fresh(scene === 'combat' ? 'sword' : scene === 'staff' ? 'staff' : scene === 'torch' ? 'torch' : null);
  if (scene === 'walk') {
    for (const surface of ['sand', 'soft', 'gravel']) {
      G.world.terrain.build({ seed: 7, duneAmp: 0, duneScale: 70, flats: [{ x: 0, z: 0, r: 80, fall: 5 }], soft: surface === 'soft' ? [{ x: 0, z: 0, r: 80 }] : [], gravel: surface === 'gravel' ? [{ x: 0, z: 0, r: 80 }] : [] });
      pl.teleport(0, 12, Math.PI); cam.yaw = Math.PI; cam.snap(); idle(); await tick(12);
      if (G.world.terrain.surfaceAt(0, 12) !== surface) throw Error('Terrain fixture did not produce ' + surface);
      mark(surface + '-walk'); await drive(2.4, { x: 0, y: 0.7 });
      mark(surface + '-run'); await drive(2.4, { x: 0, y: 1 }); idle(); await tick(24);
    }
  } else if (scene === 'ride') {
    await CM.heroes(['wadha']); const camel = CM.spawn('wadha', { x: 3, z: 0, yaw: Math.PI });
    mark('mount-and-rise'); let done = false;
    pl.mount(camel).then(() => { done = true; }, e => { throw e; });
    if (!await until(() => done, 10, idle)) throw Error('Mount did not finish');
    mark('sand-walk'); await drive(3, { x: 0, y: 0.7 });
    mark('pace-and-gallop'); await drive(6, { x: 0, y: 1 }, ['run']);
    G.world.terrain.build({ seed: 7, duneAmp: 0, duneScale: 70, flats: [{ x: 0, z: 0, r: 200, fall: 5 }], gravel: [{ x: 0, z: 0, r: 200 }] });
    mark('gravel-ride'); await drive(3, { x: 0, y: 0.7 });
    mark('brake-kneel-dismount'); await drive(2, { x: 0, y: -1 }); idle(); await tick(30); done = false;
    pl.dismount().then(() => { done = true; }, e => { throw e; });
    if (!await until(() => done, 10, idle)) throw Error('Dismount did not finish');
    await tick(45);
  } else if (scene === 'combat') {
    mark('raider-combat'); const foe = R.spawn('review_raider', { model: 'raider', weapon: 'sword', x: 0, z: 1.9, yaw: 0, style: 'basic' });
    foe.guard = () => false;
    const encounter = fight.start({ id: 'audio_review', foes: [foe], arena: { cx: 0, cz: 0, r: 14 } }); encounter.nextAttack = 0.5;
    const plans = [], order = ['take', 'block', 'parry', 'dodge', 'parry', 'take']; let attack = 0, counterUntil = -1, lastStrike = -9;
    const off = G.events.on('combat:telegraph', e => plans.push({ kind: order[attack++ % order.length], impact: fight.clock + e.in }));
    const offParry = G.events.on('combat:parry', () => { counterUntil = fight.clock + fight.TIMING.counter - 0.1; });
    for (let k = 0; k < 20 * 60; k++) {
      if (fight.player.poise < 50) fight.player.poise = 100;
      encounter.nextAttack = Math.min(encounter.nextAttack, fight.clock + 1.4);
      let guard = false, dodge; const press = [];
      for (let j = plans.length - 1; j >= 0; j--) { const p = plans[j], d = p.impact - fight.clock;
        if (p.kind === 'block' && d <= 0.45 && d > -0.3) guard = true;
        if (p.kind === 'parry' && d <= 0.1 && d > -0.25) guard = true;
        if (p.kind === 'dodge' && d <= 0.1) { dodge = { x: 1, y: 0 }; plans.splice(j, 1); continue; }
        if (d < -0.4) plans.splice(j, 1);
      }
      if (!guard && fight.clock < counterUntil && fight.clock - lastStrike > 0.3) { press.push('strike'); lastStrike = fight.clock; counterUntil = -1; }
      G.input.feed({ move: { x: 0, y: 0 }, hold: guard ? ['guard'] : [], press, dodge }); await tick();
    }
    off(); offParry(); encounter.end(); idle(); await tick(45);
  } else {
    const staff = scene === 'staff'; await W.prepare(staff ? {} : { pack: true });
    G.state.flags.jambiya = !staff; mark(staff ? 'staff-wolf' : 'torch-wolf');
    let done = false, lunge = 0, glint = -1, tapped = false; const swings = [];
    const off = G.events.on('wolf:lunge', () => { if ((lunge++ % 3) !== 1) swings.push(G.time.now + 0.3); });
    const offQte = G.events.on('combat:qte', e => { if (e.glint) { glint = G.time.now; tapped = false; } });
    const start = staff ? W.duel({ wolf: { x: 0, z: -3 }, swings: 3, feints: 0.2, grapple: 'kick' }) : (() => { W.spawnPack({ cx: 0, cz: 4, radius: 9, arc: { centerYaw: Math.PI, width: 200 } }); return W.wave({ target: pl, lunges: 4, gap: 2.2, feints: 0, grapple: 'jambiya' }); })();
    encounter = { complete: false, result: null, error: null };
    start.then(result => { encounter.result = result; done = true; }, e => { encounter.error = String(e?.message || e); done = true; });
    encounter.complete = await until(() => done, 34, () => {
      const press = [], now = G.time.now;
      if (swings.length && now >= swings[0]) { swings.shift(); const wolf = W.next; if (wolf?.pos) cam.yaw = Math.atan2(wolf.pos.x - pl.pos.x, wolf.pos.z - pl.pos.z); pl.swing(); }
      if (glint >= 0 && !tapped && now >= glint + 0.12) { press.push('strike'); tapped = true; }
      G.input.feed({ move: { x: 0, y: 0 }, hold: [], press });
    });
    off(); offQte(); W.clear(); idle(); await tick(45);
  }
  mark('tail'); idle(); await tick(60);
  const end = Math.min(C.length, Math.ceil(C.currentTime * C.sampleRate));
  await C.proceed(); const rendered = await rendering;
  let floatPeak = 0, clippedSamples = 0;
  const channels = [0, 1].map(c => { const pcm = Int16Array.from(rendered.getChannelData(c).subarray(0, end), v => { floatPeak = Math.max(floatPeak, Math.abs(v)); if (Math.abs(v) >= 1) clippedSamples++; return Math.round(Math.max(-1, Math.min(1, v)) * 32767); }); const b = new Uint8Array(pcm.buffer); let s = ''; for (let k = 0; k < b.length; k += 32768) s += String.fromCharCode(...b.subarray(k, k + 32768)); return btoa(s); });
  return { channels, rate: C.sampleRate, ticks, segments, events, voices: window.__reviewVoices, encounter, maxReduction, floatPeak, clippedSamples, stats: G.audio.stats, fastText: G.state.fastText, musicMode: G.audio.musicMode };
}

async function gameScene(browser, base, label, scene) {
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  const errors = pageErrors(page);
  try {
    await page.addInitScript(installOffline);
    await page.goto(base + '/harness/harness.html?m=sync&test=1&seed=71&q=low');
    await page.waitForFunction(() => window.__harness?.ready || window.__harness?.error, null, { timeout: 180000 });
    const setup = await page.evaluate(() => {
      if (window.__harness.error) return window.__harness.error;
      const G = window.__harness.G, source = G.assets.audioData.bind(G.assets);
      G.assets.audioData = id => { const data = source(id); if (data) window.__reviewIds.set(data, id); return data; };
      G.audio.trace = true; G.state.fastText = false;
      document.addEventListener('pointerup', () => G.audio.unlock(), { once: true }); return null;
    });
    if (setup) throw Error(setup); await page.touchscreen.tap(25, 25);
    const r = await page.evaluate(runGameScene, scene), pcm = fromChannels(r.channels, r.rate); delete r.channels;
    const file = saveTake(label + '_' + scene, pcm), cues = [...new Set(r.voices.map(v => v.cue).filter(Boolean))];
    const required = scene === 'walk' ? ['step.sand', 'step.run', 'step.soft', 'step.gravel', ...(label === 'after' ? ['step.soft_run', 'step.gravel_run'] : [])] : scene === 'ride' ? ['pad.camel', 'pad.camel_run', 'pad.gravel', 'camel.knee', 'camel.push', 'saddle', 'land', 'saddle.stride', 'bell.stride'] : scene === 'combat' ? ['hit.body', 'block', 'clash'] : [scene === 'staff' ? 'swing.staff' : 'swing.torch', 'bark', scene === 'staff' ? 'kick' : 'stab'];
    const missingCues = required.filter(c => !cues.includes(c));
    const segmentChecks = scene === 'walk' ? r.segments.filter(s => s.label !== 'tail').map(s => {
      const [surface, gait] = s.label.split('-'), ix = r.segments.indexOf(s), end = r.segments[ix + 1]?.at ?? file.seconds;
      const count = r.events.filter(e => e.name === 'player:step' && e.at >= s.at + 0.15 && e.at < end && e.surface === surface && e.run === (gait === 'run')).length;
      return { segment: s.label, count, pass: count >= 2 };
    }) : [];
    const wolfChecks = scene === 'staff' || scene === 'torch' ? { complete: !!r.encounter?.complete && !r.encounter?.error, missingEvents: ['wolf:grapple', 'wolf:release'].filter(name => !r.events.some(e => e.name === name)) } : null;
    const wrongTorch = scene === 'staff' && r.voices.some(v => /^sfx_torch/.test(v.id || ''));
    const headroom = { pass: r.maxReduction >= -1 && r.clippedSamples === 0 && file.tp <= -0.2, maxReduction: r.maxReduction, truePeak: file.tp };
    const result = { ...file, ...r, errors, cues, missingCues, segmentChecks, wolfChecks, wrongTorch, headroom, pass: errors.length === 0 && missingCues.length === 0 && !wrongTorch && r.stats.dropped === 0 && r.stats.missing === 0 && headroom.pass && segmentChecks.every(s => s.pass) && (!wolfChecks || (wolfChecks.complete && !wolfChecks.missingEvents.length)) && file.peak > -70 && !r.fastText };
    json(path.join(OUT, label + '_' + scene + '.json'), result); log(label, scene, result.pass ? 'PASS' : 'FAIL', file.seconds.toFixed(1) + 's', missingCues.join(',')); return result;
  } finally { await page.close(); }
}

async function streamedMusic(browser, base, label) {
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  const errors = pageErrors(page);
  try {
    await page.addInitScript(() => {
      window.__reviewMedia = new Set(); window.__reviewMediaIds = new Map();
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function (...args) { window.__reviewMedia.add(this); return play.apply(this, args); };
      const objectUrl = URL.createObjectURL.bind(URL);
      URL.createObjectURL = blob => { const url = objectUrl(blob); if (blob.type === 'audio/mpeg' && window.__reviewMediaLastId) window.__reviewMediaIds.set(url, window.__reviewMediaLastId); return url; };
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (destination, ...args) {
        const result = connect.call(this, destination, ...args);
        if (destination === this.context.destination) {
          const c = this.context, d = c.__reviewSink || (c.__reviewSink = c.createMediaStreamDestination());
          connect.call(this, d); window.__reviewLiveContext = c;
        }
        return result;
      };
    });
    await page.goto(base + '/harness/harness.html?m=audio&test=1&seed=71&q=low');
    await page.waitForFunction(() => window.__harness?.ready || window.__harness?.error, null, { timeout: 180000 });
    await page.evaluate(async () => {
      if (window.__harness.error) throw Error(window.__harness.error);
      const G = window.__harness.G; G.state.fastText = false;
      for (const id of ['music_march', 'music_night', 'music_victory']) await G.assets.loadAudio(id);
      const data = G.assets.audioData.bind(G.assets);
      G.assets.audioData = id => { window.__reviewMediaLastId = id; return data(id); };
      document.addEventListener('pointerup', () => G.audio.unlock(), { once: true });
    });
    await page.touchscreen.tap(25, 25);
    const r = await page.evaluate(async () => {
      const G = window.__harness.G, c = window.__reviewLiveContext;
      if (!c || G.audio.musicMode !== 'stream') throw Error('Real streamed music path unavailable');
      G.loop.stop(); G.loop.render = false;
      await c.resume(); G.audio.setVolumes({ master: 0.9, music: 0.7, sfx: 1, voice: 1 });
      G.audio.ambience({ wind: 0, storm: 0, fire: 0, night: 0, rain: 0 });
      const chunks = [], recorder = new MediaRecorder(c.__reviewSink.stream, { mimeType: 'audio/webm;codecs=opus' });
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      const stopped = new Promise(resolve => { recorder.onstop = resolve; });
      recorder.start(100); const marks = [], progress = {}, t0 = performance.now(); let stage = -1, previous = t0;
      while (performance.now() - t0 < 12000) {
        const t = (performance.now() - t0) / 1000, next = t < 4 ? 0 : t < 8 ? 1 : t < 9 ? 2 : 3;
        if (stage !== next) { stage = next; marks.push({ at: t, stage });
          if (stage === 0) G.audio.music('music_march', { fade: 0.1 });
          if (stage === 1) G.audio.music('music_night', { fade: 0.5 });
          if (stage === 2) G.audio.music(null, { fade: 0.3 });
          if (stage === 3) G.audio.sfx('music_victory');
        }
        const now = performance.now(); G.loop.tick(Math.min(0.05, (now - previous) / 1000)); previous = now;
        for (const element of window.__reviewMedia) {
          const id = window.__reviewMediaIds.get(element.getAttribute('src'));
          if (!id || element.paused || element.readyState < 2) continue;
          const p = progress[id] || (progress[id] = { min: element.currentTime, max: element.currentTime });
          p.min = Math.min(p.min, element.currentTime); p.max = Math.max(p.max, element.currentTime);
        }
        await new Promise(resolve => setTimeout(resolve, 16));
      }
      recorder.stop(); await stopped;
      const raw = new Uint8Array(await new Blob(chunks).arrayBuffer()); let binary = '';
      for (let i = 0; i < raw.length; i += 32768) binary += String.fromCharCode(...raw.subarray(i, i + 32768));
      return { webm: btoa(binary), marks, mediaProgress: progress, mode: G.audio.musicMode, contextState: c.state };
    });
    const webm = path.join(OUT, label + '_stream.webm'), wav = path.join(OUT, label + '_stream.wav');
    fs.writeFileSync(webm, Buffer.from(r.webm, 'base64')); delete r.webm;
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-ar', '44100', '-ac', '2', wav]);
    const pcm = L.decode(wav, { ch: 2 }), take = saveTake(label + '_stream', pcm);
    const tracks = [['music_march', 1, 3.7], ['music_night', 6, 7.7], ['music_victory', 10, 11.8]].map(([id, a, b]) => {
      const span = { sr: pcm.sr, ch: 2, data: pcm.data.map(c => c.subarray(Math.round(a * pcm.sr), Math.round(b * pcm.sr))) };
      const rms = Math.max(...L.envelope(span, 50, 50)), p = r.mediaProgress[id], advanced = p ? p.max - p.min : 0;
      return { id, from: a, to: b, rms, advanced, pass: rms > -70 && advanced > 1 };
    });
    const result = { ...take, ...r, errors, tracks, pass: r.mode === 'stream' && r.contextState === 'running' && tracks.every(t => t.pass) && !errors.length };
    json(path.join(OUT, label + '_stream.json'), result); log(label, 'stream', result.pass ? 'PASS' : 'FAIL'); return result;
  } finally { await page.close(); }
}

async function eventBench(browser, label, game) {
  const takes = await E.renderEvents(browser, label === 'before' ? 'old' : 'new', E.EVENTS, 2.5, game), rows = takes.map(E.measureEvent);
  const groups = {
    movement: /^(step_|camel_walk|camel_run|camel_gravel|mount|dismount|saddle_stride|bell_stride)/,
    combat: /^(swing|hit_|counter$|block$|parry$|dodge$|rifle_|reload$|raider_fire|shot_impact|shove$|kick$|stab$)/,
    creatures: /^(wolf_|howl$|torch_swing|staff_swing|camel_bellow|camel_breath|camels_panic|calf$|qata$)/,
    environment: /^(wind|storm$|gust|fire$|night$|rain$|thunder$|pulley$|water$|drink)/,
    ui_body: /^(ui_|firasa_|star_found|objective_done|steady|thirst|breath$|collapse$|card$|thump$)/,
  };
  const files = {};
  for (const [name, re] of Object.entries(groups)) {
    const selected = takes.filter(t => re.test(t.key)); if (!selected.length) continue;
    files[name] = { ...saveTake(label + '_events_' + name, joinTakes(selected.map(t => t.pcm))), events: selected.map(t => t.key) };
  }
  const man = JSON.parse(fs.readFileSync(path.resolve(game, '../app/public/assets/manifest.json')));
  const ids = new Set(rows.flatMap(r => r.ids)), cues = new Set(rows.flatMap(r => r.cues));
  const silentUnexpected = rows.filter(r => !r.sound && r.key[0] !== '_').map(r => r.key);
  const errors = rows.flatMap(r => r.errors);
  const checks = label === 'after' ? E.evaluateEvents(takes).summary : null;
  const result = { n: rows.length, rows, files, silentUnexpected, errors, checks, observedIds: [...ids], observedCues: [...cues],
    notTriggeredIds: Object.keys(man.audio).filter(id => !ids.has(id)), notTriggeredCues: Object.keys(man.sounds || {}).filter(id => !cues.has(id)),
    note: 'Every event uses the version-specific game audio graph. The event bench supplies event/contact inputs; it is not a recording of player controls. Music here uses decoded buffers.',
    pass: !silentUnexpected.length && !errors.length && (!checks || checks.pass) };
  json(path.join(OUT, label + '_events.json'), result); log(label, 'events', rows.length, result.pass ? 'PASS' : 'FAIL', silentUnexpected.join(',')); return result;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const report = { baseline: E.BASE, generated: new Date().toISOString(), perceptualReview: 'not performed by this tool',
    levels: { master: 0.9, music: 0.7, sfx: 1, voice: 1 }, seed: 71, versions: {} };
  // Partial runs can add event/stream coverage without discarding already recorded
  // scenes. Reuse is allowed only while their complete asset/code/build inventory matches.
  for (const [label, game] of [['before', BEFORE], ['after', GAME]]) {
    const cached = path.join(OUT, label + '_summary.json');
    if (!fs.existsSync(cached) || !fs.existsSync(path.join(game, 'assets.sources.json'))) continue;
    const previous = JSON.parse(fs.readFileSync(cached)), current = inventory(game);
    if (JSON.stringify(previous.inventory) === JSON.stringify(current)) report.versions[label] = previous;
    else if (previous.stream && ['sourcesSha256', 'audioCodeSha256', 'harnessSha256'].every(k => previous.inventory[k] === current[k]) && JSON.stringify(previous.inventory.files) === JSON.stringify(current.files)) {
      // Sound-marker/cue regeneration cannot change the already-recorded HTMLAudio
      // sources or engine. Keep that bounded stream check, with its original identity.
      report.versions[label] = { game, inventory: current, scenes: {}, stream: previous.stream,
        streamReuse: { recordedManifestSha256: previous.inventory.manifestSha256, verifiedUnchanged: ['all encoded audio files', 'audio source recipes', 'audio engine source', 'built harness'] } };
    }
  }
  const browser = await E.playwright().chromium.launch(E.launchOptions(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=document-user-activation-required']));
  try {
    for (const [label, game] of versions) {
      const v = report.versions[label] = { ...(report.versions[label] || {}), game, inventory: inventory(game), scenes: report.versions[label]?.scenes || {} };
      if (!only || has('events')) v.events = await eventBench(browser, label, game);
      if (!only || selected.length || has('stream')) {
        const { createServer } = await import(pathToFileURL(path.join(game, 'tools/serve.mjs')).href);
        const server = createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        const base = 'http://127.0.0.1:' + server.address().port;
        try {
          for (const scene of selected.length ? selected : only ? [] : SCENES) v.scenes[scene] = await gameScene(browser, base, label, scene);
          if (!only || has('stream')) v.stream = await streamedMusic(browser, base, label);
        } finally { await new Promise(resolve => server.close(resolve)); }
      }
      json(path.join(OUT, label + '_summary.json'), v);
    }
  } finally { await browser.close(); }
  const before = report.versions.before, after = report.versions.after;
  if (before && after) {
    const old = new Map(before.inventory.files.map(f => [f.id, f]));
    report.paletteReplacement = { changed: after.inventory.files.filter(f => old.get(f.id)?.sha256 !== f.sha256).map(f => f.id),
      unchanged: after.inventory.files.filter(f => old.get(f.id)?.sha256 === f.sha256).map(f => f.id) };
    for (const name of [...SCENES, 'stream', ...Object.keys(before.events?.files || {}).map(k => 'events_' + k)]) {
      const b = path.join(OUT, 'before_' + name + '.wav'), a = path.join(OUT, 'after_' + name + '.wav');
      if (fs.existsSync(b) && fs.existsSync(a)) saveTake('AB_' + name, joinTakes([L.decode(b, { ch: 2 }), L.decode(a, { ch: 2 })], 0.6));
    }
  }
  report.pass = Object.values(report.versions).every(v => (!v.events || v.events.pass) && (!v.stream || v.stream.pass) && Object.values(v.scenes).every(s => s.pass));
  json(path.join(OUT, 'review.json'), report);
  console.log(JSON.stringify({ gate: 'audio-overhaul', pass: report.pass, output: OUT, versions: Object.keys(report.versions), perceptualReview: report.perceptualReview }));
  process.exitCode = report.pass ? 0 : 1;
}
if (require.main === module) main().catch(e => { console.error(e.stack || e); process.exitCode = 1; });
