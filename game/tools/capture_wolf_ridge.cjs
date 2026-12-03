#!/usr/bin/env node
/** Normal story title → Continue, from an isolated c1_ridge checkpoint. One 60 Hz trace includes
 * the opening shot, the reversal and the duel handover. --mix records the final stereo mix at real speed.
 * --movie saves 4.6 s at 844×390, 30 rendered frames/s, from the director and a side camera.
 * --motion saves the native phone frame and a fixed-detail series for the animal-motion review.
 * --photos saves smaller 10 fps stills; --soles measures 16 neutral material vertices/foot.
 * Build the checkout under test with node tools/build.mjs --dev. To repeat the release film,
 * run once with --movie --soles and again with --movie --mix, using the same output directory,
 * --phase 0.06029834132641554 (recorded normal title draw) and --ws /path/to/checkout.
 * The first image shows simulation time 2/60 s. The WAV includes 0.1 s of extra sound for alignment. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const W = require('./perf/_ws.cjs');
const syncAudio = require('./sync-audio-probe.cjs');
const args = process.argv.slice(2);
const out = path.resolve(args.includes('--out') ? args[args.indexOf('--out') + 1] : path.join(W.GAME, '.cache/ridge-review'));
const fixedStride = args.includes('--reference-stride');
const phaseIdx = args.indexOf('--phase');
const requestedPhase = phaseIdx < 0 ? null : Number(args[phaseIdx + 1]);
const movie = args.includes('--movie'), photos = movie || args.includes('--photos'), mix = args.includes('--mix');
const motion = args.includes('--motion');
const viewport = movie || motion ? { width: 844, height: 390 } : { width: 640, height: 360 };
async function soleIndices() {
  const i = args.indexOf('--soles');
  if (i < 0) return null;
  if (args[i + 1] && !args[i + 1].startsWith('--')) return JSON.parse(fs.readFileSync(args[i + 1]));
  const { loadModel, makeG } = await import(path.join(W.GAME, 'tools/quadlib.mjs'));
  const { neutralSoleIndices } = await import('./wolf_ridge_scene.mjs');
  const { loadAnimal } = await import(path.join(W.GAME, 'src/actors/quadruped.js'));
  const G = makeG({ wolf: await loadModel('wolf') }), { createAnimal } = await loadAnimal(G);
  const body = createAnimal(G, 'wolf', { scale: 1.22 });
  body.root.updateMatrixWorld(true);
  return ['l_front', 'r_front', 'l_hind', 'r_hind'].map(n => neutralSoleIndices(body.skin, body.skin.skeleton.getBoneByName(n + '_foot_end'), 1.22));
}

async function capture() {
  const soles = await soleIndices();
  const { createServer } = await import(path.join(W.GAME, 'tools/serve.mjs'));
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await W.playwright().chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1, hasTouch: true });
    if (requestedPhase !== null) {
      const source = fs.readFileSync(path.join(W.GAME, 'src/core/rng.js'), 'utf8');
      await page.route('**/__ridge_rng.js', route => route.fulfill({ contentType: 'text/javascript', body: source }));
    }
    if (mix) await page.addInitScript(() => {
      // Render the game's original stereo graph, including ambience, panners, buses and
      // limiter. Suspend the audio renderer at frame boundaries so GPU speed cannot stretch
      // the 60 Hz sequence. The listener still unlocks from the trusted title tap.
      window.AudioContext = function () {
        const c = window.ridgeContext = new OfflineAudioContext(2, 44100 * 16, 44100);
        c.pauseAt = c.suspend.bind(c); c.playFromPause = c.resume.bind(c);
        Object.defineProperty(c, 'state', { get: () => 'running' });
        c.resume = c.suspend = () => Promise.resolve();
        return c;
      };
      window.webkitAudioContext = window.AudioContext;
      window.__hsDataId = new WeakMap(); window.__hsTick = () => {};
      const start = AudioBufferSourceNode.prototype.start;
      window.ridgeVoices = [];
      AudioBufferSourceNode.prototype.start = function (...args) {
        if (this.hsWho === 'ridgeWolf') window.ridgeVoices.push({ cue: this.hsCue, t: window.__G.time.now });
        return start.apply(this, args);
      };
    });
    else await page.addInitScript(syncAudio);
    await page.addInitScript(() => localStorage.setItem('hs1899.save.v1', JSON.stringify({
      v: 2, chapter: 1, beat: 'c1_ridge', unlocked: 1, done: false, settings: { quality: 'medium' },
    })));
    await page.goto('http://127.0.0.1:' + server.address().port + '/?dev=1&seed=71&q=medium');
    await page.waitForFunction(() => window.__G?.state.mode === 'title');
    if (movie || motion) await page.addStyleTag({ content: 'body > pre { display: none !important }' });
    const title = await page.evaluate(async ({ fixedStride, requestedPhase }) => {
      const G = window.__G;
      G.loop.stop(); G.loop.render = false; G.quality.freeze(true);
      G.audio.trace = true;
      const data = G.assets.audioData.bind(G.assets);
      G.assets.audioData = id => { const bytes = data(id); if (bytes) window.__hsDataId.set(bytes, id); return bytes; };
      const review = window.ridgeReview = { actions: [], contacts: [], events: [], frames: [] };
      // A normal title can wait an arbitrary number of frames. Restart only the decorative
      // random stream when the level loads so an A/B uses the same initial stride.
      if (fixedStride) G.events.on('level:loaded', () => { G.vrng = G.rng.fork('ridge-review'); });
      G.events.on('ui:start', e => review.actions.push({ continued: !!e.continue }));
      G.events.on('card:show', e => review.actions.push({ card: e.id }));
      G.events.on('anim:contact', e => {
        if (e.actor?.root?.name !== 'ridgeWolf') return;
        review.body = e.actor;
        review.contacts.push({ time: G.time.now + (e.in || 0), foot: e.foot || null, kind: e.kind, clip: e.clip });
      });
      for (const name of ['wolf:telegraph', 'wolf:lunge', 'wolf:bite', 'wolf:repelled', 'wolf:driven']) {
        G.events.on(name, () => review.events.push({ time: G.time.now, name }));
      }
      // Inspect the live mixer in the already-loaded development module. The first
      // backstep has no contact event on older saves/builds, so contact handlers alone miss it.
      const chunks = performance.getEntriesByType('resource').map(e => e.name).filter(url => /\/chunks\/chunk-[\w-]+\.js$/.test(url));
      const libs = await Promise.all(chunks.map(url => import(url)));
      if (requestedPhase !== null) {
        // Replay the title's original decoration stream on both versions. The wolf is its
        // fourth draw after level:loaded; the director still creates and animates the actor.
        const { makeRng } = await import('/__ridge_rng.js');
        const lookup = makeRng('visual'); let draw = 0;
        do { draw++; if (Math.abs(lookup.next() - requestedPhase) < 1e-12) break; } while (draw < 100000);
        if (draw < 4 || draw === 100000) throw Error('The supplied phase is not a known normal visual draw');
        G.events.on('level:loaded', () => {
          G.vrng = makeRng('visual');
          for (let i = 0; i < draw - 4; i++) G.vrng.next();
        });
      }
      const mixer = libs.find(lib => lib.AnimationMixer)?.AnimationMixer.prototype;
      if (!mixer) throw Error('Development build did not expose the Three.js mixer');
      const update = mixer.update;
      mixer.update = function (dt) {
        if (!review.mixer) for (let node = this.getRoot(); node; node = node.parent) {
          if (node.name === 'ridgeWolf') { review.mixer = this; break; }
        }
        return update.call(this, dt);
      };
      return G.t('ui.continue');
    }, { fixedStride, requestedPhase });
    await page.getByRole('button', { name: title, exact: true }).tap();
    await page.waitForFunction(() => window.ridgeReview.actions.some(a => a.card === 'recap'), null, { timeout: 120000 });
    if (mix) {
      const take = await page.evaluate(async () => {
        const G = __G, ctx = window.ridgeContext, dt = 1 / 60;
        await G.audio.installMotion();
        let first = null, captured = 0, frame = 0;
        let rejectClock;
        const failure = new Promise((_, reject) => { rejectClock = reject; });
        async function advance() {
          G.loop.tick(dt);
          if (first) captured++;
          else if (G.scene.getObjectByName('ridgeWolf')?.visible && G.state.mode === 'cine') first = { sample: Math.round(ctx.currentTime * ctx.sampleRate), sim: G.time.now };
          for (let k = 0; k < 6; k++) await null;
          if (captured < 282 && ++frame < 15 * 60) ctx.pauseAt((frame + 1) * dt).then(advance).catch(rejectClock);
          await ctx.playFromPause();
        }
        ctx.pauseAt(dt).then(advance).catch(rejectClock);
        const rendered = await Promise.race([ctx.startRendering(), failure]);
        if (!first || captured !== 282) throw Error('Incomplete scene in recorded audio');
        const sampleCount = Math.round(4.7 * ctx.sampleRate);
        const channels = [0, 1].map(ch => {
          const span = rendered.getChannelData(ch).subarray(first.sample, first.sample + sampleCount);
          const pcm = Int16Array.from(span, v => Math.round(Math.max(-1, Math.min(1, v)) * 32767));
          const bytes = new Uint8Array(pcm.buffer);
          let binary = ''; for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
          return btoa(binary);
        });
        return { channels, seconds: 4.7, rate: ctx.sampleRate, frameCount: captured, start: first, voices: window.ridgeVoices, contacts: window.ridgeReview.contacts };
      });
      fs.mkdirSync(out, { recursive: true });
      const channels = take.channels.map(base64 => {
        const bytes = Buffer.from(base64, 'base64');
        return Float32Array.from(new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2), n => n / 32767);
      });
      delete take.channels;
      require('./audiolib.cjs').writeWav(path.join(out, 'mix.wav'), channels, take.rate);
      fs.writeFileSync(path.join(out, 'mix.json'), JSON.stringify(take));
      console.log(JSON.stringify({ frames: take.frameCount, rate: take.rate, voices: take.voices.length }));
      return;
    }
    const start = await page.evaluate(async soles => {
      const G = __G, review = window.ridgeReview;
      // Allow actual chapter streaming, decoding and the ordinary recap to finish.
      for (let i = 0; i < 3600; i++) {
        G.loop.tick(1 / 60); window.__hsTick();
        const root = G.scene.getObjectByName('ridgeWolf');
        if (root?.visible) {
          let skin; root.traverse(node => { if (node.isSkinnedMesh) skin = node; });
          if (!skin || G.state.beat !== 'c1_ridge' || !G.audio.unlocked) throw Error('Ridge rig or audio unavailable');
          review.root = root; review.skin = skin; review.soles = soles; review.toes = ['l_front', 'r_front', 'l_hind', 'r_hind'].map(n => skin.skeleton.getBoneByName(n + '_foot_end'));
          review.fade = document.querySelector('.fade'); review.side = G.camera.clone(); review.point = root.position.clone();
          return { t: G.time.now, title: review.actions, scale: root.scale.x, audioUnlocked: G.audio.unlocked };
        }
        await new Promise(resolve => setTimeout(resolve, 8));
      }
      throw Error('Ridge checkpoint did not resume from ' + G.state.mode + ' ' + G.state.beat);
    }, soles);
    fs.mkdirSync(out, { recursive: true });
    if (motion) { await require('./capture_animal_motion.cjs').frames(page, out, 'wolf'); return; }
    const stride = movie ? 2 : 6;
    for (let frame = 0; frame < 720; frame += stride) {
      const sample = frame / stride;
      const shots = await page.evaluate(async ({ stride, takePhoto, movie }) => {
        const G = __G, r = window.ridgeReview, root = r.root;
        for (let k = 0; k < stride; k++) {
          G.loop.tick(1 / 60); window.__hsTick();
          for (let n = 0; n < 6; n++) await null;
          root.updateMatrixWorld(true);
          const toes = r.toes.map(toe => {
            const p = toe.getWorldPosition(r.point);
            return [p.x, p.y - G.world.terrain.heightAt(p.x, p.z), p.z];
          });
          const gait = {};
          let phase = null;
          for (const a of r.mixer?._actions || []) {
            const clip = a.getClip();
            if (!['walk', 'trot', 'run', 'stalk'].includes(clip.name)) continue;
            gait[clip.name] = a.getEffectiveWeight();
            if (clip.name === 'walk') phase = a.time / clip.duration;
          }
          const soles = r.soles?.map(indices => indices.map(i => {
            const p = r.skin.localToWorld(r.skin.getVertexPosition(i, r.point));
            return [p.x, p.y, p.z, G.world.terrain.heightAt(p.x, p.z)];
          }));
          r.frames.push({ time: G.time.now, mode: G.state.mode, beat: G.state.beat,
            phase, gait, soles, cameraFov: G.camera.fov, cameraQuaternion: G.camera.quaternion.toArray(),
            cameraAspect: G.camera.aspect, canvasSize: [G.canvas.width, G.canvas.height],
            fade: r.fade?.style.display === 'none' ? 0 : Number(r.fade?.style.opacity || 0),
            root: root.position.toArray(), yaw: root.rotation.y, camera: G.camera.position.toArray(), toes });
        }
        if (!takePhoto) return;
        const image = camera => {
          G.renderer.render(G.scene, camera);
          return G.canvas.toDataURL('image/jpeg', 0.84).split(',')[1];
        };
        const p = root.position;
        r.side.position.set(p.x + 3.1, p.y + 0.63, p.z - 0.55); r.side.lookAt(p.x, p.y + 0.56, p.z);
        const side = image(r.side), main = image(G.camera);
        // The video includes the same DOM fade, subtitles and letterbox as a player sees.
        return movie ? { side } : { side, main };
      }, { stride, takePhoto: photos && frame < 276, movie });
      if (movie && shots) await page.screenshot({ path: path.join(out, 'main' + String(sample).padStart(3, '0') + '.jpg'), type: 'jpeg', quality: 88 });
      if (shots) for (const [view, data] of Object.entries(shots)) {
        fs.writeFileSync(path.join(out, view + String(sample).padStart(3, '0') + '.jpg'), Buffer.from(data, 'base64'));
      }
    }
    const record = await page.evaluate(() => {
      const r = window.ridgeReview;
      const sounds = window.__hsSounds.filter(s => !s.cancelled && s.who === 'ridgeWolf').map(s => ({
        cue: s.cue, id: s.id, peak: s.gt + Math.max(0, s.when - s.ct) + window.__hsPeak(s.buf, s.offset, s.dur) / s.rate,
      }));
      return { contacts: r.contacts, sounds, events: r.events, frames: r.frames };
    });
    fs.writeFileSync(path.join(out, 'trace.json'), JSON.stringify({ start, ...record }));
    console.log(JSON.stringify({ start, frames: record.frames.length, contacts: record.contacts.length, sounds: record.sounds.length, photos }));
  } finally { if (browser) await browser.close(); server.close(); }
}
capture().catch(e => { console.error(e); process.exitCode = 1; });
