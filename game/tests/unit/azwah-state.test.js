import test from 'node:test';
import assert from 'node:assert/strict';
import { AZWAH_CONTRACTS, AZWAH_UPGRADES, createAzwahState, normalizeAzwahState, reduceAzwah, getAzwahGoal } from '../../src/systems/azwah-state.js';

const cloned = value => JSON.parse(JSON.stringify(value));
function act(state, type, fields = {}) {
  const before = JSON.stringify(state);
  const result = reduceAzwah(state, { type, ...fields });
  assert.equal(JSON.stringify(state), before, type + ' must not mutate the last durable state');
  assert.equal(result.ok, true, type + ': ' + result.reason);
  assert.deepEqual(normalizeAzwahState(cloned(result.state)), result.state, type + ' survives a save/reload');
  return result.state;
}
function start(state = createAzwahState()) {
  if (state.water < 100) state = act(state, 'FILL_WATER');
  return act(state, 'START_CONTRACT');
}
function deliver(state, route = 'ridge', claim = true) {
  state = start(state);
  state = act(state, 'REACH_FORK');
  state = act(state, 'CHOOSE_ROUTE', { route });
  state = act(state, 'REACH_AMBUSH');
  if (route === 'wadi') state = act(state, 'WIN_FIGHT', { attemptId: state.active.attemptId });
  state = act(state, 'REACH_DELIVERY');
  return claim ? act(state, 'CLAIM_DELIVERY', { attemptId: state.active.attemptId }) : state;
}

test('opening requires the well, and every journey checkpoint survives reload before one claim', () => {
  let s = createAzwahState();
  assert.equal(s.phase, 'prepare');
  assert.equal(reduceAzwah(s, { type: 'START_CONTRACT' }).reason, 'water-needed');
  s = deliver(s, 'wadi', false);
  assert.equal(s.phase, 'return');
  assert.equal(s.supplies, 0, 'goods are not awarded at the far endpoint');
  assert.equal(s.strength, 0, 'combat standing settles with the delivered contract');
  const old = cloned(s), result = reduceAzwah(s, { type: 'CLAIM_DELIVERY', attemptId: s.active.attemptId });
  assert.ok(result.ok); assert.equal(result.receipt.type, 'delivery');
  assert.deepEqual(result.receipt.rewards, { supplies: 6, cloth: 2, leather: 2, trust: 2, strength: 1 });
  assert.deepEqual(s, old, 'receipt creation is transactional');
  s = normalizeAzwahState(cloned(result.state));
  assert.deepEqual(s.completed, [1]); assert.equal(s.active, null);
  assert.equal(reduceAzwah(s, { type: 'CLAIM_DELIVERY' }).ok, false);
  assert.equal(reduceAzwah(s, { type: 'START_CONTRACT', id: 1 }).reason, 'contract-order');
});

test('out-of-order and repeated callbacks cannot skip a fight or spend route water twice', () => {
  let s = start();
  for (const type of ['CLAIM_DELIVERY', 'WIN_FIGHT', 'REACH_AMBUSH', 'REACH_DELIVERY']) {
    assert.equal(reduceAzwah(s, { type }).ok, false, type);
  }
  s = act(s, 'REACH_FORK');
  const before = s.water;
  s = act(s, 'CHOOSE_ROUTE', { id: 'wadi' });
  assert.equal(s.water, before - 10);
  assert.equal(reduceAzwah(s, { type: 'CHOOSE_ROUTE', route: 'ridge' }).ok, false);
  assert.equal(reduceAzwah(s, { type: 'FILL_WATER' }).reason, 'away-from-camp');
  s = act(s, 'REACH_AMBUSH');
  assert.equal(s.phase, 'ambush');
  assert.equal(reduceAzwah(s, { type: 'REACH_DELIVERY' }).ok, false, 'must survive the actual fight');
  s = act(s, 'WIN_FIGHT');
  assert.equal(reduceAzwah(s, { type: 'WIN_FIGHT' }).ok, false);
});

test('a lost ambush returns empty-handed and a stale fight callback cannot win the retry', () => {
  let s = start();
  s = act(s, 'REACH_FORK'); s = act(s, 'CHOOSE_ROUTE', { route: 'wadi' }); s = act(s, 'REACH_AMBUSH');
  const oldAttempt = s.active.attemptId;
  s = act(s, 'LOSE_FIGHT', { attemptId: oldAttempt });
  assert.equal(s.phase, 'camp'); assert.equal(s.active, null);
  assert.deepEqual(s.completed, []); assert.equal(s.supplies, 0); assert.equal(s.trust, 0);
  s = start(s);
  assert.equal(s.active.id, 1); assert.ok(s.active.attemptId > oldAttempt);
  s = act(s, 'REACH_FORK'); s = act(s, 'CHOOSE_ROUTE', { route: 'wadi' }); s = act(s, 'REACH_AMBUSH');
  assert.equal(reduceAzwah(s, { type: 'WIN_FIGHT', attemptId: oldAttempt }).reason, 'attempt-stale');
  assert.equal(reduceAzwah(s, { type: 'LOSE_FIGHT', attemptId: oldAttempt }).reason, 'attempt-stale');
  s = act(s, 'WIN_FIGHT', { attemptId: s.active.attemptId });
  s = act(s, 'REACH_DELIVERY'); s = act(s, 'CLAIM_DELIVERY');
  assert.deepEqual(s.completed, [1]); assert.equal(s.supplies, 6);
});

test('first reward allows any one upgrade; every build order finishes in three trips without grinding', () => {
  const ids = AZWAH_UPGRADES.map(row => row.id);
  for (const a of ids) for (const b of ids.filter(id => id !== a)) {
    const order = [a, b, ids.find(id => id !== a && id !== b)];
    let s = createAzwahState();
    for (let i = 0; i < order.length; i++) {
      s = deliver(s, i % 2 ? 'wadi' : 'ridge');
      s = act(s, 'UPGRADE', { id: order[i] });
      assert.equal(s.upgrades[order[i]], 1);
      assert.ok(s.supplies >= 0 && s.cloth >= 0 && s.leather >= 0);
      assert.equal(reduceAzwah(s, { type: 'UPGRADE', id: order[i] }).reason, 'already-built');
    }
    assert.deepEqual(s.completed, [1, 2, 3]);
    assert.deepEqual(s.upgrades, { stores: 1, saddlebags: 1, shelter: 1 });
    assert.equal(s.trust, 6); assert.match(getAzwahGoal(s), /مكتملة/);
    assert.equal(reduceAzwah(s, { type: 'START_CONTRACT' }).reason, 'all-complete');
  }
});

test('upgrades have bounded effects on later journeys and cannot be bought on the road', () => {
  let s = deliver(createAzwahState());
  s = act(s, 'UPGRADE', { id: 'stores' });
  const afterStores = s.supplies;
  s = deliver(s);
  assert.equal(s.supplies - afterStores, 8, 'stores add two to a later delivery');
  s = act(s, 'UPGRADE', { id: 'saddlebags' });
  s = start(s); s = act(s, 'REACH_FORK');
  const water = s.water;
  s = act(s, 'CHOOSE_ROUTE', { route: 'ridge' });
  assert.equal(s.water, water - 15);
  assert.equal(reduceAzwah(s, { type: 'UPGRADE', id: 'shelter' }).reason, 'away-from-camp');
  let home = act(deliver(createAzwahState()), 'UPGRADE', { id: 'shelter' });
  home = deliver(home, 'wadi');
  assert.equal(home.water, 100, 'the prepared house refills water on a successful return');
});

test('normalization rejects corrupt economics, numeric coercion, inconsistent phases, and future saves', () => {
  const base = deliver(createAzwahState());
  const corrupt = [
    s => { s.v = 2; }, s => { delete s.v; },
    s => { s.water = Infinity; }, s => { s.water = -1; }, s => { s.water = '100'; }, s => { s.water = 0.1; },
    s => { s.supplies = 999999; }, s => { s.supplies += 1; }, s => { s.cloth = -1; }, s => { s.leather = NaN; },
    s => { s.completed = [1, 1]; }, s => { s.completed = [2]; }, s => { s.completed = ['1']; },
    s => { s.trust = 6; }, s => { s.strength = 3; }, s => { s.upgrades.stores = true; },
    s => { s.upgrades.stores = 1; }, s => { s.phase = 'return'; }, s => { s.phase = 'prepare'; },
    s => { s.nextAttempt = 1; }, s => { s.nextAttempt = Number.MAX_SAFE_INTEGER; },
  ];
  for (const change of corrupt) {
    const bad = cloned(base); change(bad);
    assert.equal(normalizeAzwahState(bad), null, change.toString());
    const result = reduceAzwah(bad, { type: 'CLAIM_DELIVERY' });
    assert.equal(result.reason, 'save-invalid'); assert.strictEqual(result.state, bad);
  }
  assert.equal(normalizeAzwahState([]), null); assert.equal(normalizeAzwahState('save'), null);
  const normalized = normalizeAzwahState({ ...base, unknown: { credit: 999 }, constructor: 'bad' });
  assert.deepEqual(normalized, base); assert.notStrictEqual(normalized, base);
  assert.deepEqual(normalizeAzwahState(null), createAzwahState());
});

test('a malformed pending delivery never manufactures a victory, route, or one-time reward', () => {
  const base = deliver(createAzwahState(), 'wadi', false);
  for (const change of [
    s => { s.active.won = false; }, s => { s.active.route = null; }, s => { s.active.route = 'ridge'; },
    s => { s.active.id = 2; }, s => { s.active.cargo = 0; }, s => { s.active.cargo = 1000; },
    s => { s.active.attemptId = s.nextAttempt; }, s => { s.active = null; },
  ]) {
    const broken = cloned(base); change(broken);
    assert.equal(normalizeAzwahState(broken), null, change.toString());
  }
});

test('invalid requests keep the original object, and valid requests can be rolled back after a failed save', () => {
  const initial = createAzwahState(), snapshot = cloned(initial);
  for (const action of [null, {}, { type: 'RESET' }, { type: 'UPGRADE', id: '__proto__' },
    { type: 'UPGRADE', id: 'stores' }, { type: 'CHOOSE_ROUTE', route: 'unknown' }]) {
    const r = reduceAzwah(initial, action);
    assert.equal(r.ok, false); assert.strictEqual(r.state, initial);
  }
  const r = reduceAzwah(initial, { type: 'FILL_WATER' });
  assert.ok(r.ok); assert.notStrictEqual(r.state, initial); assert.deepEqual(initial, snapshot);
  assert.notStrictEqual(r.state.upgrades, initial.upgrades);
  assert.notStrictEqual(r.state.completed, initial.completed);
  const final = deliver(initial, 'ridge', false), before = cloned(final);
  assert.ok(reduceAzwah(final, { type: 'CLAIM_DELIVERY' }).ok);
  assert.deepEqual(final, before, 'throwing away the proposed transaction retains an unpaid return');
});

test('each contract and upgrade has Arabic explanation and a real goal in every reachable phase', () => {
  for (const row of [...AZWAH_CONTRACTS, ...AZWAH_UPGRADES]) {
    assert.match(row.title, /[\u0600-\u06ff]/); assert.match(row.description, /[\u0600-\u06ff]/);
  }
  let s = createAzwahState();
  for (const [type, fields] of [['FILL_WATER'], ['START_CONTRACT'], ['REACH_FORK'],
    ['CHOOSE_ROUTE', { route: 'wadi' }], ['REACH_AMBUSH'], ['WIN_FIGHT'], ['REACH_DELIVERY'], ['CLAIM_DELIVERY']]) {
    assert.match(getAzwahGoal(s), /[\u0600-\u06ff]/);
    s = act(s, type, fields);
  }
  assert.match(getAzwahGoal(s), /[\u0600-\u06ff]/);
});
