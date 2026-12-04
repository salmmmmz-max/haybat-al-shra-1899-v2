#!/usr/bin/env node
/** Combat-only camera acceptance on an existing harness build. No build or publication.
 * HS_CAMERA_ROOT selects the served checkout, HS_CAMERA_OUT the evidence directory.
 * HS_CAMERA_OBSERVE=1 records a baseline without requiring the obstruction to clear.
 * A real raider mesh is placed across the settled lens/target ray. A long native
 * wind-up holds the combat focus while the camera alone has 2.5 s to find a view.
 * Visibility is raycast against opaque, non-instanced scene meshes, independent
 * of gatherCaps. HS_CAMERA_BASELINE replays the baseline's world obstruction.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const ROOT = path.resolve(process.env.HS_CAMERA_ROOT || path.join(__dirname, '../..'));
const OUT = path.resolve(process.env.HS_CAMERA_OUT || path.join(__dirname, '../../docs/reviews/combat-rhythm-20261205/camera'));
const observe = process.env.HS_CAMERA_OBSERVE === '1';
const report = { pass: false, observe, servedRoot: ROOT, cases: [], pageErrors: [] };
let browser, server;

async function prepare(page, waiting, baselineFixture) {
  return page.evaluate(async ({ waiting, baselineFixture }) => {
    const G = __harness.G, T = __THREE, C = G.sys.combat, R = G.actors.raiders, P = G.actors.player;
    if (__harness.error) throw Error(__harness.error);
    G.loop.stop(); G.loop.render = false; C.onBeatEnd(); R.clear();
    G.setMode('play'); P.teleport(0, 4, Math.PI); P.setScripted(false); G.actors.cam.snap();
    const target = R.spawn('camera-target', { model: 'leader', x: 0, z: 2.5, yaw: 0, weapon: 'sword', style: 'leader' });
    const other = R.spawn('camera-obstructor', { model: waiting ? 'leader' : 'raider', x: 9, z: 8, yaw: Math.PI, weapon: 'sword', style: 'basic' });
    const f = C.start({ id: 'camera-acceptance', foes: waiting ? [target] : [target, other], weapon: 'sword', adaptive: false, arena: { cx: 0, cz: 0, r: 20 } });
    f.nextAttack = Infinity; target.attack('slash', 60); f.attackers.push(target);
    if (!waiting) other.guard(60);
    const step = async n => { for (let i = 0; i < n; i++) { G.loop.tick(1 / 60); await Promise.resolve(); } };
    await step(180);
    const under = (o, root) => { for (; o; o = o.parent) if (o === root) return true; return false; };
    const meshes = [];
    G.scene.traverse(o => {
      if (!o.isMesh || o.isInstancedMesh || o.renderOrder >= 10 || under(o, target.actor.root)) return;
      for (let a = o; a; a = a.parent) if (!a.visible) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (m && !(m.transparent && m.opacity < .5) && m.blending !== T.AdditiveBlending) meshes.push(o);
    });
    const ray = new T.Raycaster(), p = new T.Vector3(), d = new T.Vector3();
    const points = () => {
      const s = target.actor.socket('head'), head = new T.Vector3();
      if (s?.parent?.isBone) s.getWorldPosition(head);
      else head.copy(target.pos).y += target.actor.height * .9;
      return { head, chest: head.clone().add(new T.Vector3(0, -.4, 0)), blade: target.tip(new T.Vector3()) };
    };
    const visible = at => {
      d.subVectors(at, G.camera.position); const len = d.length(); d.normalize();
      ray.set(G.camera.position, d); ray.near = .05; ray.far = len - .16;
      const hit = ray.intersectObjects(meshes, false)[0];
      p.copy(at).project(G.camera);
      return { inFrame: Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && Math.abs(p.z) < 1,
        x: (p.x + 1) * G.stage.w / 2, y: (1 - p.y) * G.stage.h / 2,
        blocker: !hit ? null : under(hit.object, other.actor.root) ? other.id : under(hit.object, P.actor.root) ? 'player' : hit.object.name || hit.object.parent?.name || 'scene' };
    };
    const sample = () => {
      G.scene.updateMatrixWorld(true); G.camera.updateMatrixWorld(true);
      for (const mesh of meshes) if (mesh.isSkinnedMesh) mesh.computeBoundingSphere();
      const cue = Object.fromEntries(Object.entries(points()).map(([k, v]) => [k, visible(v)]));
      G.camera.getWorldDirection(d);
      return { focus: f.focus?.id, participating: f.foes.includes(other), out: other.out,
        position: G.camera.position.toArray(), quaternion: G.camera.quaternion.toArray(), yaw: G.actors.cam.yaw, heading: Math.atan2(d.x, d.z),
        obstacle: other.pos.toArray(), cue, blocked: Object.values(cue).filter(v => v.blocker).length,
        blockedByOther: Object.values(cue).filter(v => v.blocker === other.id).length };
    };
    const clear = sample(), cp = G.camera.position.clone(), at = points().chest;
    const side = new T.Vector3(at.z - cp.z, 0, cp.x - at.x).normalize();
    let fixture = null;
    // Replay the baseline world position exactly. Camera orientation is an output,
    // so a changed rig must not select a different, easier obstruction for itself.
    if (baselineFixture) {
      const [x, y, z] = baselineFixture.initial.obstacle;
      other.actor.place(x, z, Math.atan2(P.pos.x - x, P.pos.z - z)); other.pos.y = y;
      fixture = { fraction: baselineFixture.fraction, offset: baselineFixture.offset, source: 'baseline-world-position', initial: sample() };
    }
    // Baseline only: first actual mesh obstruction in a deterministic grid.
    for (const t of fixture ? [] : [.55, .65, .75, .8, .85]) {
      for (const offset of [0, .15, -.15, .3, -.3]) {
        const q = cp.clone().lerp(at, t).addScaledVector(side, offset);
        other.actor.place(q.x, q.z, Math.atan2(P.pos.x - q.x, P.pos.z - q.z));
        const now = sample();
        if ([now.cue.head, now.cue.chest].some(v => v.blocker === other.id) && now.cue.head.blocker !== 'player') { fixture = { fraction: t, offset, initial: now }; break; }
      }
      if (fixture) break;
    }
    if (!fixture) throw Error('No actual raider mesh obstructed a target cue in the fixed candidate grid');
    window.cameraProbe = { G, target, other, f, step, sample, fixture, clear };
    return { clear, fixture };
  }, { waiting, baselineFixture });
}

async function shot(page, file) {
  await page.evaluate(() => { const G = __harness.G; G.renderer.render(G.scene, G.camera); });
  await page.screenshot({ path: path.join(OUT, file) });
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const { createServer } = await import(pathToFileURL(path.join(ROOT, 'game/tools/serve.mjs')).href);
  report.harnessSha256 = require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'game/.cache/harness/harness.js'))).digest('hex');
  const before = process.env.HS_CAMERA_BASELINE ? JSON.parse(fs.readFileSync(process.env.HS_CAMERA_BASELINE, 'utf8')) : null;
  server = createServer(); await new Promise(r => server.listen(0, '127.0.0.1', r));
  try {
    browser = await chromium.launch({ executablePath: process.env.HS_CHROMIUM_EXECUTABLE || undefined,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    for (const viewport of [{ width: 568, height: 320 }, { width: 390, height: 844 }]) {
      for (const waiting of [false, true]) {
        const context = await browser.newContext({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 1, locale: 'ar-SA' });
        const page = await context.newPage(); page.on('pageerror', e => report.pageErrors.push(e.message));
        await page.goto('http://127.0.0.1:' + server.address().port + '/harness/harness.html?m=combat&test=1&pose=1&loop=0&q=low&seed=71');
        await page.waitForFunction(() => window.__harness?.ready || window.__harness?.error, null, { timeout: 120000 });
        const id = `${viewport.width}x${viewport.height}-${waiting ? 'waiting' : 'engaged'}`;
        const baseline = before?.cases.find(r => r.id === id);
        if (before) assert.ok(baseline, 'Baseline camera fixture exists: ' + id);
        const setup = await prepare(page, waiting, baseline?.fixture);
        await shot(page, id + '-blocked.png');
        const frames = await page.evaluate(async () => {
          const out = [], Q = cameraProbe;
          for (let i = 1; i <= 150; i++) { await Q.step(1); out.push({ frame: i, ...Q.sample() }); }
          return out;
        });
        await shot(page, id + '-settled.png');
        const start = setup.fixture.initial, end = frames.at(-1), tail = frames.slice(-30);
        const clear = f => !f.blocked && f.cue.head.inFrame && f.cue.blade.inFrame;
        const lastBad = frames.reduce((last, f, i) => clear(f) ? last : i, -1);
        let maxStepDegrees = 0;
        const quaternionAngle = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a.reduce((v, n, i) => v + n * b[i], 0)))) * 180 / Math.PI;
        for (let i = 0; i < frames.length; i++) maxStepDegrees = Math.max(maxStepDegrees, quaternionAngle(i ? frames[i - 1].quaternion : start.quaternion, frames[i].quaternion));
        const row = { id, viewport, waiting, ...setup, end,
          settledBlockedFrames: tail.filter(f => f.blocked > 0).length,
          settledOutsideFrames: tail.filter(f => !f.cue.head.inFrame || !f.cue.blade.inFrame).length,
          firstClearFrame: frames.find(clear)?.frame ?? null,
          stableClearFrame: frames[lastBad + 1]?.frame ?? null,
          stableClearSeconds: frames[lastBad + 1]?.frame / 60 || null,
          cameraTravel: Math.hypot(...end.position.map((n, i) => n - start.position[i])),
          yawChangeDegrees: (end.yaw - start.yaw) * 180 / Math.PI, maxStepDegrees,
          headingChangeDegrees: Math.atan2(Math.sin(end.heading - start.heading), Math.cos(end.heading - start.heading)) * 180 / Math.PI,
          focusStable: frames.every(f => f.focus === 'camera-target'),
          frames: frames.filter((f, i) => i % 10 === 0 || i === frames.length - 1) };
        row.pass = row.focusStable && !row.settledBlockedFrames && !row.settledOutsideFrames && maxStepDegrees < 6;
        report.cases.push(row);
        await context.close();
      }
    }
    assert.deepEqual(report.pageErrors, []);
    if (before) {
      report.comparison = report.cases.map(after => {
        const prior = before.cases.find(r => r.id === after.id);
        assert.ok(prior, 'Baseline camera fixture exists: ' + after.id);
        const a = [...prior.clear.position, ...prior.clear.quaternion, ...prior.fixture.initial.obstacle, prior.fixture.fraction, prior.fixture.offset];
        const b = [...after.clear.position, ...after.clear.quaternion, ...after.fixture.initial.obstacle, after.fixture.fraction, after.fixture.offset];
        const maxInitialDifference = Math.max(...a.map((n, i) => Math.abs(n - b[i])));
        const maxWorldDifference = Math.max(...after.fixture.initial.obstacle.map((n, i) => Math.abs(n - prior.fixture.initial.obstacle[i])));
        return { id: after.id, maxInitialDifference, maxWorldDifference, sameFixture: maxWorldDifference < 1e-5,
          beforeBlockedFrames: prior.settledBlockedFrames, afterBlockedFrames: after.settledBlockedFrames };
      });
      assert.ok(report.comparison.every(r => r.sameFixture), 'Before/after world obstacle placements match within 0.01 mm');
    }
    report.pass = report.cases.every(r => r.pass);
    if (!observe) assert.ok(report.pass, 'A combat camera fixture stayed obstructed, left frame, lost focus, or snapped');
  } catch (e) { report.error = e.stack; throw e; }
  finally {
    fs.writeFileSync(path.join(OUT, 'combat-camera.json'), JSON.stringify(report, null, 2) + '\n');
    await browser?.close(); await new Promise(r => server.close(r));
  }
  console.log(JSON.stringify({ pass: report.pass, observe, cases: report.cases.map(({ id, pass, settledBlockedFrames, cameraTravel, maxStepDegrees }) => ({ id, pass, settledBlockedFrames, cameraTravel, maxStepDegrees })), output: OUT }));
}
main().catch(e => { console.error(e); process.exitCode = 1; });
