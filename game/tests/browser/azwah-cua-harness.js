/**
 * Temporary CUA controls for qa-azwah.html, bundled separately with __DEV__=true.
 * __hs.step is the sole clock driver. Every movement/action enters the real input
 * sampler; terrain, collisions, interactions, animations and combat stay active.
 * This file never changes checkpoints, resources, actor positions or outcomes.
 * Build from repository root: node game/tools/build-azwah-qa.mjs
 * Serve dist and open /qa-azwah.html?test=1. Exclude this temporary page and
 * dist/qa/ from deployment; production must not expose these test controls.
 */
import { POIS } from '../../src/chapters/azwah-region.js';

if (!__DEV__ || new URLSearchParams(location.search).get('test') !== '1') {
  throw new Error('The CUA harness requires a development entry and ?test=1.');
}

const style = document.createElement('style');
style.textContent = `
  #azwah-qa, #azwah-qa-show { position:fixed; z-index:10000; direction:ltr; font:12px/1.35 system-ui,sans-serif; color:#eef4ff; }
  #azwah-qa { inset:auto 8px 8px; padding:8px; border:1px solid #7187a5; border-radius:8px; background:#101c2ff2; max-height:37vh; overflow:auto; touch-action:pan-y; }
  #azwah-qa[hidden], #azwah-qa-show[hidden] { display:none; }
  #azwah-qa .qa-row { display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:6px; }
  #azwah-qa button, #azwah-qa select, #azwah-qa-show { min-height:30px; padding:4px 9px; border:1px solid #8aa0bd; border-radius:4px; color:#f3f6ff; background:#263d5b; font:inherit; touch-action:manipulation; }
  #azwah-qa button:disabled { opacity:.48; }
  #azwah-qa output { display:block; white-space:pre-wrap; user-select:text; font:11px/1.35 ui-monospace,monospace; }
  #azwah-qa strong { margin-right:auto; }
  #azwah-qa-show { bottom:6px; right:6px; opacity:.8; }
`;
document.head.appendChild(style);
const panel = document.createElement('section');
panel.id = 'azwah-qa'; panel.setAttribute('aria-label', 'QA deterministic time controls');
panel.innerHTML = `
  <div class="qa-row"><strong>QA · real engine · fixed 60 Hz simulation</strong><button id="qa-read" type="button">Read state</button><button id="qa-hide" type="button">Hide QA</button></div>
  <div class="qa-row"><label for="qa-target">Target</label><select id="qa-target">
    <option value="goal">Current goal</option><option value="camel">Camel</option><option value="well">Well</option><option value="home">Camp</option><option value="fork">Fork</option><option value="ridge">Ridge</option><option value="wadi">Wadi</option><option value="delivery">Delivery</option><option value="foe">Nearest foe</option>
  </select><button data-command="walk" type="button">Walk toward target 5 sec</button><button data-command="face" type="button">Turn camera toward target</button><button data-command="interact" type="button">Interact hold 2 sec</button></div>
  <div class="qa-row"><button data-command="step2" type="button">Step 2 sec</button><button data-command="step5" type="button">Step 5 sec</button><button data-command="step10" type="button">Step 10 sec</button><button data-command="step01" type="button">Step 0.1 sec</button>
    <button data-command="forward" type="button">Forward 1 sec</button><button data-command="back" type="button">Back 1 sec</button><button data-command="left" type="button">Left 1 sec</button><button data-command="right" type="button">Right 1 sec</button></div>
  <div class="qa-row"><button data-command="strike" type="button">Strike + 0.7 sec</button><button data-command="guardstrike" type="button">Strike while guarding 0.7 sec</button><button data-command="guard" type="button">Guard 2 sec</button><button data-command="parry" type="button">Guard 0.2 sec</button><button data-command="dodge" type="button">Dodge + 0.6 sec</button><button data-command="tactic" type="button">Tactic + 0.2 sec</button></div>
  <output id="qa-status" aria-live="polite">Waiting for test API…</output>
`;
const show = document.createElement('button');
show.id = 'azwah-qa-show'; show.type = 'button'; show.textContent = 'QA'; show.hidden = true;
document.body.append(panel, show);
const status = panel.querySelector('#qa-status'), targetSelect = panel.querySelector('#qa-target');
const controls = [...panel.querySelectorAll('[data-command]')];
let hs = null, busy = true, last = 'Waiting for test API…';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const wrap = value => Math.atan2(Math.sin(value), Math.cos(value));
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const round = value => Number.isFinite(value) ? +value.toFixed(2) : null;
const stopFeed = () => hs?.input({ move: { x: 0, y: 0 }, hold: [] });
function disable(value) { for (const button of controls) button.disabled = value; targetSelect.disabled = value; }
disable(true);

// The harness module precedes the game module in this test page. Intercept only
// API registration, to disable fastText BEFORE boot can start a mount animation.
// That test shortcut otherwise teleports scripted approach paths. No loop starts.
const apiReady = new Promise(resolve => {
  const accept = api => { api.G.state.fastText = false; resolve(api); };
  if (window.__hs) { accept(window.__hs); return; }
  Object.defineProperty(window, '__hs', {
    configurable: true,
    get() { return undefined; },
    set(api) {
      Object.defineProperty(window, '__hs', { configurable: true, writable: true, value: api });
      accept(api);
    },
  });
});

function point(value) {
  if (typeof value === 'function') return point(value());
  const p = value?.pos || value?.position || value;
  return p && Number.isFinite(p.x) && Number.isFinite(p.z) ? p : null;
}
function target() {
  if (!hs) return null;
  const G = hs.G, choice = targetSelect.value;
  if (choice === 'goal') return point(G.sys.objectives.current?.at);
  if (choice === 'camel') return point(G.actors.camels.get('azwah-camel'));
  if (choice === 'foe') {
    const origin = G.actors.player.pos;
    const foes = G.sys.combat?.active?.foes || G.sys.azwah?.fight?.foes || [];
    return foes.filter(f => !f.out).map(f => point(f) || point(f.actor) || point(f.npc)).filter(Boolean)
      .sort((a, b) => Math.hypot(a.x - origin.x, a.z - origin.z) - Math.hypot(b.x - origin.x, b.z - origin.z))[0] || null;
  }
  return POIS[choice] || null;
}
function describe(message = last) {
  last = message;
  if (!hs) { status.textContent = message; return; }
  const G = hs.G, p = G.actors.player, s = G.sys.azwah?.state, t = target();
  const fight = G.sys.azwah?.fight;
  status.textContent = message + '\n' + JSON.stringify({
    ready: !!G.sys.azwah, simSeconds: round(G.time.now), frame: G.time.frame,
    mode: G.state.mode, paused: G.time.scale === 0, inputLocked: G.input.locked,
    phase: s?.phase, contract: s?.active?.id || null, route: s?.active?.route || null,
    player: { x: round(p.pos.x), z: round(p.pos.z), yaw: round(p.yaw), mode: p.mode },
    target: targetSelect.value, distance: t ? round(Math.hypot(t.x - p.pos.x, t.z - p.pos.z)) : null,
    interaction: G.sys.interact.current?.id || null,
    fight: fight ? { state: fight.state, player: G.sys.combat.player.state, poise: round(G.sys.combat.player.poise),
      foes: fight.foes.map(f => ({ state: f.state, poise: round(f.poise), out: !!f.out,
        distance: round(Math.hypot(f.pos.x - p.pos.x, f.pos.z - p.pos.z)) })), stats: fight.stats } : null,
    water: s?.water, completed: s?.completed,
    renderCalls: G.renderer.info.render.calls, triangles: G.renderer.info.render.triangles,
    errors: hs.errors.slice(-3),
  });
}

// Batches retain the existing API's ten microtask turns after EVERY 1/60s tick.
// Avoid task timers here: cloud browsers throttle even zero-delay timers.
async function advance(frames, beforeBatch = null) {
  const batch = beforeBatch ? 30 : 120;
  for (let done = 0; done < frames;) {
    if (beforeBatch) beforeBatch();
    const count = Math.min(batch, frames - done);
    await hs.step(count);
    done += count;
    describe(`${last.split('\n')[0].replace(/ · \d+\/\d+ ticks$/, '')} · ${done}/${frames} ticks`);
    await Promise.resolve();
  }
}
async function walk() {
  if (!target()) throw new Error('Selected target is unavailable.');
  await advance(300, () => {
    const G = hs.G, p = G.actors.player, at = target();
    if (!at) { stopFeed(); return; }
    const dx = at.x - p.pos.x, dz = at.z - p.pos.z, distance = Math.hypot(dx, dz);
    const stop = targetSelect.value === 'foe' ? 1.4 : targetSelect.value === 'camel' ? 2.1 : p.mode === 'mounted' ? 4.5 : 3;
    if (distance <= stop) { stopFeed(); return; }
    if (p.mode === 'mounted') {
      const error = wrap(Math.atan2(dx, dz) - p.yaw);
      hs.input({ move: { x: -clamp(error * 1.8, -0.55, 0.55), y: Math.abs(error) < 1.1 ? 0.55 : 0 }, hold: [] });
    } else {
      const basis = G.actors.cam.moveYaw ?? G.actors.cam.yaw;
      hs.input({ move: { x: (-Math.cos(basis) * dx + Math.sin(basis) * dz) * 0.6 / distance,
        y: (Math.sin(basis) * dx + Math.cos(basis) * dz) * 0.6 / distance }, hold: [] });
    }
  });
}
async function face() {
  if (!target()) throw new Error('Selected target is unavailable.');
  await advance(60, () => {
    const G = hs.G, at = target(), p = G.actors.player.pos;
    if (!at) return;
    const error = wrap(Math.atan2(at.x - p.x, at.z - p.z) - G.actors.cam.yaw);
    hs.input({ look: { x: -clamp(error, -0.25, 0.25) / (G.save.settings.sens || 1), y: 0 } });
  });
}
async function command(name, label) {
  if (busy || !hs?.G.sys.azwah) return;
  busy = true; disable(true); stopFeed(); describe(label);
  try {
    if (name === 'walk') await walk();
    else if (name === 'face') await face();
    else if (name.startsWith('step')) await advance(({ step2: 120, step5: 300, step10: 600, step01: 6 })[name]);
    else if (name === 'interact') { hs.input({ hold: ['interact'] }); await advance(120); }
    else if (name === 'strike') { hs.input({ press: ['strike'] }); await advance(42); }
    else if (name === 'guardstrike') { hs.input({ hold: ['guard'], press: ['strike'] }); await advance(42); }
    else if (name === 'guard' || name === 'parry') { hs.input({ hold: ['guard'] }); await advance(name === 'guard' ? 120 : 12); }
    else if (name === 'dodge') { hs.input({ dodge: { x: 1, y: 0 } }); await advance(36); }
    else if (name === 'tactic') { hs.input({ press: ['technique'] }); await advance(12); }
    else {
      const directions = { forward: [0, 0.6], back: [0, -0.6], left: [-0.6, 0], right: [0.6, 0] };
      const [x, y] = directions[name]; hs.input({ move: { x, y } }); await advance(60);
    }
    stopFeed(); await hs.step(1);
    describe(label + ' — done. ' + (hs.G.time.scale === 0 ? 'Game is paused: use its real panel controls.' : ''));
  } catch (error) {
    describe(label + ' — ' + String(error?.stack || error));
  } finally {
    stopFeed(); busy = false; disable(false);
  }
}

for (const event of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'keydown', 'keyup']) {
  panel.addEventListener(event, e => e.stopPropagation());
  show.addEventListener(event, e => e.stopPropagation());
}
panel.querySelector('#qa-hide').onclick = () => { panel.hidden = true; show.hidden = false; };
show.onclick = () => { panel.hidden = false; show.hidden = true; describe(); };
panel.querySelector('#qa-read').onclick = () => describe();
targetSelect.onchange = () => describe();
for (const button of controls) button.onclick = () => command(button.dataset.command, button.textContent);

async function boot() {
  hs = await apiReady;
  // A restored mounted save may await a real approach/mount during installAzwah.
  // Pump the same clock while assets finish, then stop at the interactive scene.
  let pumps = 0;
  while (!hs.G.sys.azwah) {
    const fatal = document.getElementById('hs-fatal');
    if (fatal && !fatal.classList.contains('hidden')) throw new Error(fatal.textContent);
    if (++pumps > 6000) throw new Error('Azwah installation did not finish.');
    describe('Test API ready; completing game boot…');
    await hs.step(30);
    await delay(25);
  }
  await hs.step(2);
  busy = false; disable(false); panel.dataset.ready = 'true';
  describe('Ready. Use real game panels for contract/route/upgrade choices. This clock is simulation time, not an FPS measurement.');
}
boot().catch(error => { describe('QA boot failed: ' + String(error?.stack || error)); panel.dataset.ready = 'error'; });
