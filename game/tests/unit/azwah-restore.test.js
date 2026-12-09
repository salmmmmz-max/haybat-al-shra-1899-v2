import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createAzwahState, reduceAzwah } from '../../src/systems/azwah-state.js';
import { POIS, AZWAH_LEVEL } from '../../src/chapters/azwah-region.js';

// Exercise the actual installer with rendering/assets/UI replaced by boundaries.
// A deliberately unresolved mount represents paused or throttled simulation.
const compiled = await build({
  entryPoints: [fileURLToPath(new URL('../../src/systems/azwah.js', import.meta.url))],
  bundle: true, platform: 'node', format: 'esm', write: false,
  plugins: [{ name: 'restore-boundaries', setup(b) {
    b.onLoad({ filter: /azwah-region\.js$/ }, () => ({ contents:
      `export const POIS=${JSON.stringify(POIS)}, AZWAH_LEVEL=${JSON.stringify({ bounds: AZWAH_LEVEL.bounds })}, AZWAH_ASSETS=[];
       export function createAzwahRegion(){return globalThis.__restoreFixture.region}` }));
    b.onLoad({ filter: /azwah-save\.js$/ }, () => ({ contents:
      'export function createAzwahSave(){return globalThis.__restoreFixture.save}' }));
    b.onLoad({ filter: /azwah-panel\.js$/ }, () => ({ contents:
      'export function createAzwahPanel(){return globalThis.__restoreFixture.panel}' }));
  } }],
});
const { installAzwah } = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].contents).toString('base64'));
const noop = () => {};
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
function events() {
  const listeners = new Map();
  return { on(name, fn) { const list = listeners.get(name) || []; list.push(fn); listeners.set(name, list); },
    emit(name, data) { for (const fn of listeners.get(name) || []) fn(data); } };
}

test('paused mounted restore publishes boot, refuses all interim saves/title, then completes normally', { timeout: 2000 }, async () => {
  const prior = Object.fromEntries(['document', 'window', 'location', '__restoreFixture'].map(k => [k, globalThis[k]]));
  const docEvents = events(), winEvents = events(), order = [], writes = [], opened = [];
  globalThis.document = { hidden: true, addEventListener: docEvents.on,
    createElement: () => ({ id: '', hidden: false, textContent: '' }) };
  globalThis.window = { addEventListener: winEvents.on };
  globalThis.location = { href: '/survival.html' };
  let state = createAzwahState();
  for (const type of ['FILL_WATER', 'START_CONTRACT', 'REACH_FORK']) state = reduceAzwah(state, { type }).state;
  let releaseMount;
  const mountWait = new Promise(resolve => { releaseMount = resolve; });
  const actor = () => ({ pos: { x: 0, y: 0, z: 0 }, yaw: 0,
    place(x, z, yaw = 0) { this.pos.x = x; this.pos.z = z; this.yaw = yaw; }, stop: noop });
  const camel = actor(), player = actor();
  Object.assign(player, { mode: 'foot', equip: noop,
    teleport: player.place,
    mount(c) { order.push('mount'); this.mode = 'scripted'; return mountWait.then(() => { this.mode = 'mounted'; this.pos = { ...c.pos }; }); },
  });
  const ev = events();
  let G;
  const fixture = {
    region: { bindCamel: noop, applyCamp: noop, dispose: noop },
    panel: { update: noop, dispose: noop, open(name) { opened.push(name); G.setPaused(true); }, isOpen: false },
    save: { load: () => ({ state, world: { player: { x: 6, z: 30, yaw: 0 }, camel: { x: 10, z: 30, yaw: 0 }, mounted: true }, settings: null, status: 'loaded' }),
      save(s, world, settings) { writes.push(structuredClone({ s, world, settings })); return true; }, blocked: false },
  };
  globalThis.__restoreFixture = fixture;
  G = {
    story: { text: {} }, state: { mode: 'loading' }, time: { now: 0, scale: 1 }, events: ev,
    save: { settings: { quality: 'low', textScale: 1 }, commit: () => true }, quality: { set: noop },
    assets: { loadModel: async () => {}, model: () => ({}), loadGroup: async () => {} },
    world: { level: { load: async () => ({}) } }, levelScope: { closed: false, onEnd: noop },
    actors: { player, camels: { heroes: async () => {}, spawn: () => camel }, npcs: { spawn: actor },
      cam: { snap: noop, frame: async () => {} },
      caravan: { members: [], form() { assert.equal(G.sys.azwah.save(), false, 'assembly still owns busy'); order.push('assemble'); }, follow: noop, halt: noop } },
    sys: { survival: { set: noop, lockDrink: noop }, firasa: { setAllowed: noop }, objectives: { set: noop },
      director: { stop: noop }, interact: { add: () => ({ setEnabled: noop, setLabel: noop }) } },
    loop: { add: noop },
    ui: { root: { classList: { add: noop, toggle: noop }, style: { setProperty: noop }, dataset: {}, appendChild: noop },
      loading: { set: noop, show(on) { if (!on) order.push('uncover'); } }, hud: { show: noop, toast: noop, prompt: noop } },
    setPaused(on) { this.time.scale = on ? 0 : 1; },
    setMode(mode) { this.state.mode = mode; ev.emit('state:mode', { mode }); if (mode === 'play' && document.hidden) this.setPaused(true); },
    t: key => key,
  };
  try {
    const api = await installAzwah(G);
    assert.equal(G.sys.azwah, api, 'boot finishes while the animation is pending');
    assert.deepEqual(order, ['uncover', 'mount']);
    assert.equal(G.time.scale, 0);
    assert.deepEqual(opened, [], 'route panel cannot pause the mounting sequence');
    assert.equal(api.save(), false);
    assert.equal(G.save.commit(), false);
    G.save.settings.quality = 'medium';
    ev.emit('settings:changed'); winEvents.emit('pagehide'); docEvents.emit('visibilitychange');
    assert.equal(writes.length, 0, 'every public/lifecycle save preserves the mounted checkpoint');

    // Run the actual menu handler in its two small enclosing bindings.
    const source = readFileSync(new URL('../../src/ui/menus.js', import.meta.url), 'utf8');
    const declaration = source.match(/  function returnToTitle\(\) \{[\s\S]*?\n  \}/)?.[0];
    assert.ok(declaration);
    let titleShown = 0;
    const returnToTitle = new Function('G', 'menus', declaration + '; return returnToTitle;')(G, {
      hideAll: noop, showTitle() { titleShown++; },
    });
    returnToTitle();
    assert.equal(G.state.mode, 'play'); assert.equal(titleShown, 0); assert.equal(writes.length, 0);

    G.setPaused(false); releaseMount(); await flush();
    assert.deepEqual(order, ['uncover', 'mount', 'assemble']);
    assert.deepEqual(opened, ['route']);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].world.mounted, true);
    assert.equal(writes[0].settings.quality, 'medium', 'settings changed during restore settle afterwards');
    returnToTitle();
    assert.equal(G.state.mode, 'title'); assert.equal(titleShown, 1); assert.equal(location.href, './');
    assert.ok(writes.every(write => write.world.mounted));
  } finally {
    for (const [key, value] of Object.entries(prior)) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; }
  }
});
