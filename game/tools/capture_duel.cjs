#!/usr/bin/env node
/** Record the genuine duel trial in a local development build at seed 71 and medium quality.
 * Run node tools/build.mjs --dev in the checkout to be recorded, then pass its game directory.
 *   node tools/capture_duel.cjs GAME OUT                 # 60 Hz combat events and input trace
 *   node tools/capture_duel.cjs GAME OUT FIRST LAST      # JPEG sequence, 30 fps, 844 x 390
 *   node tools/capture_duel.cjs GAME OUT --mix           # 17 s of stereo 16-bit LE PCM, 44.1 kHz
 *   node tools/capture_duel.cjs GAME OUT --contacts [--offset | --left | --late | --30hz | --120hz]
 *   node tools/capture_duel.cjs GAME OUT --grips duel|guard|wadi # matched hand details and phone frames
 * Add --browser webkit at the end to use Playwright WebKit.
 * Contact variants stop the approach 15 cm earlier. --left reverses the lateral input,
 * --late guards 50 ms before impact, and the rate variants step the same trial at 30/120 Hz.
 * FIRST and LAST are inclusive combat ticks (use an even span, e.g. 86 233). One image follows
 * each pair of simulation ticks. Choose comparable intervals relative to the first hitch and
 * charge telegraphs from the trace if an AI change alters the interval between attacks.
 * The chapter loads normally. The driver reads the real encounter and sends only movement,
 * guard, dodge and strike inputs; the player's original camera, HUD, animations and audio remain active.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit } = require('playwright');
const [gameDir, outputDir, ...options] = process.argv.slice(2);
const useWebKit = options.at(-2) === '--browser' && options.at(-1) === 'webkit';
if (useWebKit) options.splice(-2);
const mix = options.length === 1 && options[0] === '--mix';
const variants = ['--offset', '--left', '--late', '--30hz', '--120hz'];
const contacts = options[0] === '--contacts' &&
  (options.length === 1 || (options.length === 2 && variants.includes(options[1])));
const variation = contacts ? options[1]?.slice(2) || 'review' : null;
const hz = variation === '30hz' ? 30 : variation === '120hz' ? 120 : 60;
const side = variation === 'left' ? -0.55 : variation === 'offset' ? 0.4 : 0.35;
const guardLead = variation === 'late' ? 0.05 : 0.1;
const gripScene = options.length === 2 && options[0] === '--grips' && ['duel', 'guard', 'wadi'].includes(options[1]) ? options[1] : null;
const fightId = gripScene === 'wadi' ? 'r_wadi.1' : 'r_duel';
const offset = contacts && variation !== 'review';
const first = Number(contacts ? 0 : options[0] || 0), last = Number(contacts ? 0 : options[1] || 0);
const movie = options.length === 2 && Number.isSafeInteger(first) && Number.isSafeInteger(last)
  && first >= 0 && last > first && (last - first + 1) % 2 === 0;
if (!gameDir || !outputDir || (options.length && !mix && !movie && !contacts && !gripScene)) {
  console.error('Usage: node tools/capture_duel.cjs GAME OUT [FIRST LAST | --mix | --contacts [--offset | --left | --late | --30hz | --120hz] | --grips duel|guard|wadi] [--browser webkit]');
  process.exit(1);
}

// Three's ray-to-segment result is bounded at its origin. Clamp its far end
// to the other segment too, so swords are finite in both world and screen space.
function bladeGap(first, second) {
  const { Line3, Ray, Vector3 } = require('three');
  const point = ([x, y, z = 0]) => new Vector3(x, y, z);
  const [a, b] = first.map(point);
  const [c, d] = second.map(point);
  const edge = new Line3(c, d);
  const nearest = new Vector3();
  if (a.equals(b) && c.equals(d)) return a.distanceTo(c);
  if (a.equals(b)) return a.distanceTo(edge.closestPointToPoint(a, true, nearest));
  if (c.equals(d)) return c.distanceTo(new Line3(a, b).closestPointToPoint(c, true, nearest));
  const ray = new Ray(a, b.clone().sub(a).normalize());
  const squared = ray.distanceSqToSegment(c, d, nearest);
  if (a.distanceToSquared(nearest) <= a.distanceToSquared(b)) return Math.sqrt(Math.max(0, squared));
  return b.distanceTo(edge.closestPointToPoint(b, true, nearest));
}

async function main() {
  const { createServer } = await import(path.resolve(gameDir, 'tools/serve.mjs'));
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    fs.mkdirSync(outputDir, { recursive: true });
    browser = useWebKit ? await webkit.launch({ executablePath: process.env.HS_WEBKIT_EXECUTABLE }) : await chromium.launch({
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    });
    const page = await browser.newPage({
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 1,
      locale: 'ar-SA',
    });
    page.setDefaultTimeout(180000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    if (mix)
      await page.addInitScript(() => {
        // Advance the real mixing graph alongside the simulation, even on a slow software GPU.
        window.AudioContext = function () {
          const ctx = (window.duelMix = new OfflineAudioContext(2, 44100 * 80, 44100));
          ctx.at = ctx.suspend.bind(ctx);
          ctx.proceed = ctx.resume.bind(ctx);
          Object.defineProperty(ctx, 'state', { get: () => 'running' });
          ctx.resume = ctx.suspend = () => Promise.resolve();
          return ctx;
        };
        window.webkitAudioContext = window.AudioContext;
      });
    const entry = gripScene === 'wadi' ? 'ch=7&beat=r_wadi' : 'try=duel';
    await page.goto('http://127.0.0.1:' + server.address().port + '/?' + entry + '&dev=1&seed=71&q=medium');
    await page.waitForFunction(() => window.__G?.loop.running);
    await page.evaluate(({ contacts, offset, hz, side, guardLead, gripScene, fightId }) => {
      const G = window.__G;
      G.loop.stop();
      G.loop.render = false;
      G.quality.freeze(true);
      const state = (window.duelReview = {
        tick: -1,
        steps: 0,
        events: [],
        actions: [],
        cameraFrames: [],
        pending: [],
        lastStrike: -100,
      });
      if (contacts) {
        state.contacts = [];
        let latest, lastHand;
        function surfaces(foe) {
          const player = G.actors.player;
          const hand = foe.actor.root.getObjectByName('RightHand');
          const v = player.pos.clone();
          const edge = (weapon, hilt, tip) =>
            [hilt, tip].map((y) => weapon.localToWorld(v.set(0, y, 0)).toArray());
          const world = [
            edge(player.itemObject, 0.15, player.item === 'jambiya' ? 0.33 : 0.93),
            edge(foe.wObj, 0.16, 0.93),
          ];
          G.camera.updateMatrixWorld(true);
          const pixels = world.map((segment) => segment.map((point) => {
            v.fromArray(point).project(G.camera);
            return [(1 + v.x) * 422, (1 - v.y) * 195];
          }));
          const wrist = hand.getWorldPosition(v).toArray();
          // Keep the actual transforms for replay against the checked-in GLB surfaces.
          const matrices = [player.itemObject, foe.wObj].map((weapon) => weapon.matrixWorld.toArray());
          return { tick: state.tick, world, pixels, wrist, matrices };
        }
        G.events.on('combat:parry', ({ foe }) => {
          latest = { tick: state.tick, previousWrist: lastHand, decision: surfaces(foe), held: [] };
          state.contacts.push(latest);
        });
        state.readContact = (foe) => {
          if (latest && state.tick - latest.tick <= 4) latest.held.push(surfaces(foe));
          const hand = foe.actor.root.getObjectByName('RightHand');
          lastHand = hand.getWorldPosition(foe.pos.clone()).toArray();
        };
      }
      // Record body positions at chest height in viewport pixels, from the player's camera.
      function position(root) {
        if (!root) return null;
        const p = root.getWorldPosition(root.position.clone());
        p.y += 1.2;
        p.project(G.camera);
        return [Math.round((p.x + 1) * 422), Math.round((1 - p.y) * 195)];
      }
      for (const name of [
        'telegraph',
        'feint',
        'strike',
        'parry',
        'hit',
        'swing',
        'dodge',
        'riposte',
        'down',
        'yield',
        'shout',
        'end',
      ]) {
        G.events.on('combat:' + name, (e) => {
          const combat = G.sys.combat,
            foe = e?.foe || combat.active?.foes[0];
          state.events.push({
            name,
            kind: e?.kind || null,
            target: e?.on || null,
            frame: state.tick,
            time: +(state.tick / hz).toFixed(3),
            leader: foe?.state,
            poise: foe?.poise,
            own: combat.player.poise,
            playerAt: position(G.actors.player.actor.root),
            leaderAt: position(foe?.actor.root),
          });
          if (name === 'telegraph')
            state.pending.push({
              at: combat.clock + e.in,
              charge: e.kind === 'charge',
              until: combat.clock + e.in + (e.kind === 'double' ? 0.56 : 0.19),
            });
        });
      }
      // Wait for a visible attack, guard shortly before impact, and use the counter opening.
      // The real leader determines attack order, timing and geometry on both checkouts.
      state.frame = async function (draw) {
        const combat = G.sys.combat,
          fight = combat.active;
        if (fight?.id === fightId) {
          ++state.tick;
          const foe = fight.foes[0],
            now = combat.clock,
            player = G.actors.player.pos;
          const distance = Math.hypot(foe.pos.x - player.x, foe.pos.z - player.z);
          let guard = false,
            dodge;
          const press = [];
          state.pending = state.pending.filter((p) => now < p.until);
          for (const p of state.pending) {
            if (p.charge && !p.dodged && now >= p.at - 0.14) {
              dodge = { x: 1, y: 0 };
              p.dodged = true;
            }
            if (!p.charge && now >= p.at - guardLead && now < p.until && foe.state !== 'stagger') guard = true;
          }
          // The default contact angle hides the right hand behind the robe. An ordinary
          // camera drag and held guard expose it in the guard comparison.
          if (gripScene === 'guard' && state.tick >= 75 && state.tick <= 140) guard = true;
          if (guard !== state.guard) {
            state.actions.push({ frame: state.tick, action: guard ? 'guard on' : 'guard off' });
            state.guard = guard;
          }
          if (dodge) state.actions.push({ frame: state.tick, action: 'evade' });
          if (!guard && distance <= 2.4 && combat.player.counter && now - state.lastStrike > 0.25) {
            press.push('strike');
            state.lastStrike = now;
            state.actions.push({ frame: state.tick, action: 'strike' });
          }
          G.input.feed({
            move: {
              x: offset && state.tick < (65 / 60) * hz && distance > 1.9 ? side : 0,
              y: distance > (offset ? 2.25 : 2.1) && !state.pending.length ? 0.8 : 0,
            },
            look: gripScene === 'guard' && state.tick >= 30 && state.tick <= 140 ? { x: -0.035, y: -0.012 } : undefined,
            hold: guard ? ['guard'] : [],
            press,
            dodge,
          });
        } else {
          let move = { x: 0, y: 0 };
          const objective = gripScene === 'wadi' && G.sys.objectives.current;
          if (G.state.mode === 'play' && objective?.key === 'r_wadi.obj' && objective.at) {
            // Walk from the Wadi checkpoint to the first wave's authored objective.
            const p = G.actors.player.pos;
            const angle = Math.atan2(objective.at.x - p.x, objective.at.z - p.z) - G.actors.cam.yaw;
            move = { x: -Math.sin(angle), y: Math.cos(angle) };
          }
          G.input.feed({
            move,
            hold: [],
            press: G.state.mode === 'dialogue' && state.steps % 22 === 0 ? ['skip'] : [],
          });
        }
        ++state.steps;
        G.loop.render = draw;
        G.loop.tick(1 / hz);
        if (fight?.id === fightId) {
          if (state.readContact) state.readContact(fight.foes[0]);
          state.cameraFrames.push({
            tick: state.tick,
            position: G.camera.position.toArray(),
            quaternion: G.camera.quaternion.toArray(),
            fov: G.camera.fov,
          });
        }
        for (let k = 0; k < 6; k++) await null;
      };
    }, { contacts, offset, hz, side, guardLead, gripScene, fightId });
    await page.addStyleTag({ content: 'body > pre { display:none !important; }' });
    // A real finger gesture unlocks the ordinary game audio graph.
    await page.touchscreen.tap(25, 45);
    if (mix) {
      const data = await page.evaluate(async () => {
        const ctx = window.duelMix,
          G = window.__G,
          s = window.duelReview;
        if (!ctx || !G.audio.unlocked) throw Error('A real gesture did not unlock the offline mix');
        await G.audio.installMotion();
        let i = 0,
          firstSample = null,
          rejectClock;
        const failure = new Promise((_, reject) => {
          rejectClock = reject;
        });
        async function advance() {
          await s.frame(false);
          if (s.tick === 0 && firstSample === null) firstSample = Math.round(ctx.currentTime * ctx.sampleRate);
          if (s.tick < 1020) {
            if (++i >= 79 * 60) throw Error('Duel failed to reach the charge');
            ctx
              .at((i + 1) / 60)
              .then(advance)
              .catch(rejectClock);
          }
          await ctx.proceed();
        }
        ctx
          .at(1 / 60)
          .then(advance)
          .catch(rejectClock);
        const audio = await Promise.race([ctx.startRendering(), failure]);
        if (firstSample === null || s.tick < 1020) throw Error('Incomplete game mix');
        const frames = 17 * 44100,
          interleaved = new Int16Array(frames * 2);
        let energy = 0,
          peak = 0;
        for (let ch = 0; ch < 2; ch++) {
          const values = audio.getChannelData(ch).subarray(firstSample, firstSample + frames);
          for (let k = 0; k < frames; k++) {
            const a = values[k];
            energy += a * a;
            peak = Math.max(peak, Math.abs(a));
            interleaved[k * 2 + ch] = Math.round(Math.max(-1, Math.min(1, a)) * 32767);
          }
        }
        let binary = '';
        const bytes = new Uint8Array(interleaved.buffer);
        for (let k = 0; k < bytes.length; k += 32768) binary += String.fromCharCode(...bytes.subarray(k, k + 32768));
        return {
          pcm: btoa(binary),
          events: s.events,
          actions: s.actions,
          firstSample,
          frames,
          rate: 44100,
          peak,
          rms: Math.sqrt(energy / (frames * 2)),
        };
      });
      fs.writeFileSync(path.join(outputDir, 'mix.pcm'), Buffer.from(data.pcm, 'base64'));
      delete data.pcm;
      fs.writeFileSync(path.join(outputDir, 'mix.json'), JSON.stringify(data, null, 2));
      console.log(JSON.stringify({ rate: data.rate, frames: data.frames, peak: data.peak, rms: data.rms }));
      return;
    }
    const start = await page.evaluate(async (fightId) => {
      const s = window.duelReview,
        G = window.__G;
      for (let i = 0; i < 12000; i++) {
        if (G.sys.combat.active?.id === fightId)
          return { mode: G.state.mode, beat: G.state.beat, gametime: G.time.now };
        await s.frame(false);
        if (i % 6 === 0) await new Promise((r) => setTimeout(r, 4));
      }
      throw Error('Duel failed to start: ' + G.state.mode + ' ' + G.state.beat);
    }, fightId);
    if (gripScene) {
      await require('./capture_grip_frames.cjs').capture(page, gripScene, outputDir);
      if (errors.length) throw Error(errors.join('\n'));
      return;
    }
    const stopFrame = movie ? last : 17 * hz;
    let frame = 0,
      rendered = 0;
    while (frame <= stopFrame) {
      const end =
        movie && frame >= first
          ? Math.min(stopFrame, frame + 1)
          : Math.min(stopFrame, movie ? first - 1 : stopFrame, frame + 29);
      const draw = movie && end >= first;
      await page.evaluate(
        async ({ n, draw }) => {
          for (let i = 0; i < n; i++) await window.duelReview.frame(draw && i === n - 1);
        },
        { n: end - frame + 1, draw },
      );
      if (draw) {
        const file = path.join(outputDir, 'frame-' + String(rendered++).padStart(4, '0') + '.jpg');
        await page.screenshot({ path: file, type: 'jpeg', quality: 91 });
      }
      frame = end + 1;
    }
    const data = await page.evaluate(() => {
      const { events, actions, cameraFrames, tick } = window.duelReview,
        G = window.__G;
      return {
        events,
        actions,
        cameraFrames,
        tick,
        mode: G.state.mode,
        objective: document.querySelector('.hud .obj')?.innerText,
        canvas: [G.canvas.width, G.canvas.height],
        camera: G.camera.type,
      };
    });
    if (data.tick < stopFrame || errors.length)
      throw Error(
        'Incomplete duel or page errors: ' + JSON.stringify({ tick: data.tick, required: stopFrame, errors }),
      );
    Object.assign(data, {
      entry: '/?try=duel',
      seed: 71,
      hz,
      viewport: [844, 390],
      start,
      first,
      last,
      rendered,
      errors,
    });
    if (contacts) {
      const parries = await page.evaluate(() => window.duelReview.contacts);
      if (!parries.length) throw Error('No parry sampled');
      for (const parry of parries) {
        if (parry.held.length !== 5) throw Error('Incomplete five-tick contact sample at tick ' + parry.tick);
        for (const frame of [parry.decision, ...parry.held]) {
          frame.gapMeters = bladeGap(...frame.world);
          frame.gapPixels = bladeGap(...frame.pixels);
        }
      }
      const report = {
        approach: variation,
        browser: useWebKit ? 'webkit' : 'chromium',
        viewport: data.viewport,
        seed: data.seed,
        hz: data.hz,
        parries,
      };
      fs.writeFileSync(path.join(outputDir, 'contacts.json'), JSON.stringify(report, null, 2));
    }
    fs.writeFileSync(path.join(outputDir, 'trace.json'), JSON.stringify(data, null, 2));
    console.log(JSON.stringify({ rendered, events: data.events.length, actions: data.actions.length, errors }));
  } finally {
    await browser?.close();
    await new Promise((r) => server.close(r));
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
