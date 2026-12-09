/**
 * The first Azwah slice: three journeys, one paid receipt per journey, three camp
 * improvements. Pure transactions let the caller persist before committing the
 * scene change. Position checks, escort movement and combat belong to the mode.
 * Unknown/future or inconsistent saves return null: never silently replace them.
 */
export const AZWAH_UPGRADES = Object.freeze([
  Object.freeze({ id: 'stores', title: 'مخزن المؤن', description: 'رتّب الزاد وجهّز مكانًا لحمولات القوافل.',
    cost: Object.freeze({ supplies: 6, cloth: 2, leather: 1 }), benefit: 'كل تسليم جاي يزيد مؤنك وحدتين.' }),
  Object.freeze({ id: 'saddlebags', title: 'خرج الرحلة', description: 'جهّز الناقة بعدّة تحمل ماء الطريق.',
    cost: Object.freeze({ supplies: 4, cloth: 1, leather: 2 }), benefit: 'يقل ماء درب المرتفع إلى ١٥، ودرب الوادي إلى ٥.' }),
  Object.freeze({ id: 'shelter', title: 'بيت العزوة', description: 'وسّع المضرب وجهّز منزلاً لربعك.',
    cost: Object.freeze({ supplies: 6, cloth: 2, leather: 1 }), benefit: 'ربعك يجهّزون الماء كاملًا عند رجعتك من كل عقد.' }),
]);

export const AZWAH_CONTRACTS = Object.freeze([
  Object.freeze({ id: 1, title: 'زاد المضرب', description: 'أوصل أول قافلة للمورد، وارجع بزاد تبني به مضربك.', cargo: 100, foes: 1,
    reward: Object.freeze({ supplies: 6, cloth: 2, leather: 2, trust: 2 }),
    ridgeText: 'درب أطول حول المرتفع؛ تتفادى الكمين وتستهلك ماء أكثر.',
    wadiText: 'درب أقصر في الوادي؛ أثر فارس يبيّن أن الطريق فيه كمين.' }),
  Object.freeze({ id: 2, title: 'عهد التاجر', description: 'التاجر وثق برجعتك؛ حمولة ثانية تنتظر حمايتك.', cargo: 100, foes: 2,
    reward: Object.freeze({ supplies: 6, cloth: 2, leather: 2, trust: 2 }),
    ridgeText: 'خذ الدرب الآمن حول المرتفع واحفظ عهد التاجر.',
    wadiText: 'اختصر من الوادي، لكن هالمرة الأثر يدل على فارسين.' }),
  Object.freeze({ id: 3, title: 'درب العزوة', description: 'أتم العهد الثالث؛ صار للمضرب اسم عند أهل القوافل.', cargo: 100, foes: 2,
    reward: Object.freeze({ supplies: 6, cloth: 2, leather: 2, trust: 2 }),
    ridgeText: 'قد القافلة حول المرتفع؛ معرفتك بالدرب تحمي الحمولة.',
    wadiText: 'واجه اللي على درب الوادي وأثبت قوة عزوتك.' }),
]);

const PHASES = ['prepare', 'outbound', 'route', 'escort', 'ambush', 'delivery', 'return', 'camp'];
const AT_CAMP = ['prepare', 'camp'];
const MONEY = ['supplies', 'cloth', 'leather'];
const UPGRADE_IDS = AZWAH_UPGRADES.map(row => row.id);
const integer = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;
const plain = v => !!v && typeof v === 'object' && !Array.isArray(v)
  && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const hasId = (items, id) => items.find(row => row.id === id);
const readyAtCamp = state => AT_CAMP.includes(state.phase) && !state.active;
const waterCost = (state, route) => route === 'ridge' ? (state.upgrades.saddlebags ? 15 : 25)
  : (state.upgrades.saddlebags ? 5 : 10);

export function createAzwahState() {
  return { v: 1, phase: 'prepare', water: 25, supplies: 0, cloth: 0, leather: 0,
    trust: 0, strength: 0, upgrades: { stores: 0, saddlebags: 0, shelter: 0 },
    completed: [], active: null, nextAttempt: 1 };
}

/** Read known fields only, with no coercion or resource grants. null = reject. */
export function normalizeAzwahState(raw) {
  if (raw == null) return createAzwahState();
  if (!plain(raw) || raw.v !== 1 || !PHASES.includes(raw.phase)
      || !integer(raw.water, 0, 100) || !integer(raw.supplies, 0, 24)
      || !integer(raw.cloth, 0, 6) || !integer(raw.leather, 0, 6)
      || !integer(raw.trust, 0, 6) || !integer(raw.strength, 0, 3)
      || !integer(raw.nextAttempt, 1, 1000000) || !plain(raw.upgrades)
      || !Array.isArray(raw.completed) || raw.completed.length > 3) return null;
  if (raw.completed.some((id, i) => id !== i + 1) || raw.trust !== raw.completed.length * 2
      || raw.strength > raw.completed.length || raw.nextAttempt <= raw.completed.length
      || UPGRADE_IDS.some(id => raw.upgrades[id] !== 0 && raw.upgrades[id] !== 1)) return null;
  const state = createAzwahState();
  for (const name of ['phase', 'water', ...MONEY, 'trust', 'strength', 'nextAttempt']) state[name] = raw[name];
  for (const id of UPGRADE_IDS) state.upgrades[id] = raw.upgrades[id];
  state.completed = [...raw.completed];
  // No improvement can have been bought before a successful delivery. A spent
  // resource cannot reappear because a malformed upgrade marker was discarded.
  const spent = { supplies: 0, cloth: 0, leather: 0 };
  let bought = 0;
  for (const row of AZWAH_UPGRADES) if (state.upgrades[row.id]) {
    bought++;
    for (const name of MONEY) spent[name] += row.cost[name];
  }
  if (bought > state.completed.length) return null;
  const count = state.completed.length;
  // Cloth and leather have no other source or sink. Supplies can include the
  // store's +2 bonus on deliveries after it was bought; check its possible range.
  if (state.cloth !== count * 2 - spent.cloth || state.leather !== count * 2 - spent.leather) return null;
  const baseSupplies = count * 6 - spent.supplies;
  const storeBonus = state.supplies - baseSupplies;
  if (storeBonus < 0 || storeBonus % 2 || storeBonus > (state.upgrades.stores ? Math.max(0, count - 1) * 2 : 0)) return null;

  if (raw.active == null) {
    if (!AT_CAMP.includes(state.phase)) return null;
    // prepare means the opening well instruction; completed journeys stay camp.
    if (state.phase === 'prepare' && count) return null;
    return state;
  }
  const a = raw.active;
  if (!plain(a) || readyAtCamp(state) || AT_CAMP.includes(state.phase)
      || a.id !== count + 1 || !hasId(AZWAH_CONTRACTS, a.id)
      || !integer(a.attemptId, 1, state.nextAttempt - 1)
      || a.attemptId !== state.nextAttempt - 1 || a.cargo !== 100 || typeof a.won !== 'boolean') return null;
  if (state.phase === 'outbound' || state.phase === 'route') {
    if (a.route !== null || a.won) return null;
  } else {
    if (a.route !== 'ridge' && a.route !== 'wadi') return null;
    if (state.phase === 'ambush' && (a.route !== 'wadi' || a.won)) return null;
    if (state.phase === 'escort' && a.won) return null;
    if ((state.phase === 'delivery' || state.phase === 'return') && a.won !== (a.route === 'wadi')) return null;
  }
  state.active = { id: a.id, attemptId: a.attemptId, route: a.route, cargo: a.cargo, won: a.won };
  return state;
}

/** Immutable transaction; caller checks proximity and persists result.state first. */
export function reduceAzwah(previous, action) {
  const state = normalizeAzwahState(previous);
  const fail = reason => ({ ok: false, state: previous, reason });
  if (!state) return fail('save-invalid');
  if (!plain(action) || typeof action.type !== 'string') return fail('action-invalid');
  // Async scene callbacks should carry this token. A callback from an aborted
  // attempt is unable to complete a later retry of the same contract.
  if (action.attemptId !== undefined && (!state.active || action.attemptId !== state.active.attemptId)) return fail('attempt-stale');
  let receipt;
  switch (action.type) {
    case 'FILL_WATER':
      if (!readyAtCamp(state)) return fail('away-from-camp');
      if (state.water === 100) return fail('water-full');
      state.water = 100;
      receipt = { type: 'water', title: 'القربة مليانة', text: 'الماء جاهز؛ جهّز القافلة من لوحة المضرب.' };
      break;
    case 'START_CONTRACT': {
      if (!readyAtCamp(state)) return fail('journey-active');
      const id = state.completed.length + 1;
      const contract = hasId(AZWAH_CONTRACTS, id);
      if (!contract) return fail('all-complete');
      if (action.id !== undefined && action.id !== id) return fail('contract-order');
      if (state.water < 70) return fail('water-needed');
      if (state.nextAttempt >= 1000000) return fail('attempt-limit');
      state.active = { id, attemptId: state.nextAttempt++, route: null, cargo: contract.cargo, won: false };
      state.phase = 'outbound';
      receipt = { type: 'start', id, attemptId: state.active.attemptId, title: contract.title,
        text: 'عهدك بدأ. قد القافلة للمفترق واقرأ الأثر قبل تختار الدرب.' };
      break;
    }
    case 'REACH_FORK':
      if (state.phase !== 'outbound') return fail('phase');
      state.phase = 'route';
      break;
    case 'CHOOSE_ROUTE': {
      if (state.phase !== 'route') return fail('phase');
      const route = action.route ?? action.id;
      if (route !== 'ridge' && route !== 'wadi') return fail('route-invalid');
      const cost = waterCost(state, route);
      if (state.water < cost) return fail('water-needed');
      state.water -= cost;
      state.active.route = route;
      state.phase = 'escort';
      receipt = { type: 'route', id: route, title: route === 'ridge' ? 'درب المرتفع' : 'درب الوادي',
        text: route === 'ridge' ? 'خذ القافلة حول المرتفع؛ استهلك الطريق ' + cost + ' من الماء.'
          : 'قد القافلة بحذر؛ خصومك عند الوادي. استهلك الطريق ' + cost + ' من الماء.' };
      break;
    }
    case 'REACH_AMBUSH':
      if (state.phase !== 'escort') return fail('phase');
      state.phase = state.active.route === 'wadi' ? 'ambush' : 'delivery';
      break;
    case 'WIN_FIGHT':
      if (state.phase !== 'ambush') return fail('phase');
      state.active.won = true;
      state.phase = 'delivery';
      break;
    case 'LOSE_FIGHT':
      if (state.phase !== 'ambush') return fail('phase');
      receipt = { type: 'loss', id: state.active.id, attemptId: state.active.attemptId,
        title: 'رجعت بسلام', text: 'ما وصلت الحمولة. ما خسرت مؤن مضربك؛ عبّ الماء وجرّب العقد من جديد.' };
      state.active = null;
      state.phase = 'camp';
      break;
    case 'REACH_DELIVERY':
      if (state.phase !== 'delivery') return fail('phase');
      state.phase = 'return';
      break;
    case 'CLAIM_DELIVERY': {
      if (state.phase !== 'return' || !state.active) return fail('phase');
      const a = state.active;
      if (action.id !== undefined && action.id !== a.id) return fail('contract-order');
      if (state.completed.includes(a.id)) return fail('already-claimed');
      const contract = hasId(AZWAH_CONTRACTS, a.id);
      const rewards = { ...contract.reward, strength: a.won ? 1 : 0 };
      if (state.upgrades.stores) rewards.supplies += 2;
      for (const name of [...MONEY, 'trust', 'strength']) state[name] += rewards[name];
      if (state.upgrades.shelter) state.water = 100;
      state.completed.push(a.id);
      state.active = null;
      state.phase = 'camp';
      receipt = { type: 'delivery', id: a.id, attemptId: a.attemptId, route: a.route,
        title: 'وصل الزاد للمضرب', rewards,
        text: contract.title + ' اكتمل. لك ' + rewards.supplies + ' مؤن، و٢ نسيج، و٢ جلد. وثقة التاجر زادت.' };
      break;
    }
    case 'UPGRADE': {
      if (!readyAtCamp(state)) return fail('away-from-camp');
      const upgrade = hasId(AZWAH_UPGRADES, action.id);
      if (!upgrade) return fail('upgrade-invalid');
      if (state.upgrades[upgrade.id]) return fail('already-built');
      if (MONEY.some(name => state[name] < upgrade.cost[name])) return fail('resources-needed');
      for (const name of MONEY) state[name] -= upgrade.cost[name];
      state.upgrades[upgrade.id] = 1;
      receipt = { type: 'upgrade', id: upgrade.id, title: upgrade.title + ' جاهز', text: upgrade.benefit };
      break;
    }
    default: return fail('action-invalid');
  }
  return { ok: true, state, reason: null, ...(receipt ? { receipt } : {}) };
}

export function getAzwahGoal(state) {
  if (!state) return 'ابدأ من البئر وعبّ القربة.';
  switch (state.phase) {
    case 'prepare': return state.water < 70 ? 'روح للبئر وعبّ قربة الماء.' : 'القربة جاهزة؛ جهّز القافلة من لوحة المضرب.';
    case 'outbound': return 'قد القافلة للمفترق. خل ربعك والحمولة قريبين منك.';
    case 'route': return 'اقرأ الأثر واختر: المرتفع الآمن أو الوادي الأقصر.';
    case 'escort': return state.active?.route === 'ridge' ? 'خذ القافلة حول المرتفع إلى المورد.' : 'قد القافلة للوادي وانتبه للكمين.';
    case 'ambush': return 'احم القافلة: صدّ، تنحّ، وافتح لك فرصة للضرب.';
    case 'delivery': return 'وصلت الدرب؛ أوصل القافلة عند المورد.';
    case 'return': return 'ارجع للمضرب بالحمولة وسلّم الزاد.';
    case 'camp':
      if (state.completed.length === AZWAH_CONTRACTS.length) return UPGRADE_IDS.every(id => state.upgrades[id])
        ? 'مضربك كبر، وربعك صاروا عزوة. العقود الثلاثة مكتملة.' : 'العقود الثلاثة مكتملة؛ كمّل تجهيز مضربك بالمؤن اللي كسبتها.';
      if (state.completed.length && UPGRADE_IDS.some(id => !state.upgrades[id])) return 'جهّز مضربك، وعبّ الماء، ثم خذ عهدًا جديدًا.';
      return state.water < 70 ? 'عبّ الماء من البئر وجرّب العقد من جديد.' : 'جهّز القافلة من لوحة المضرب.';
    default: return 'ارجع للمضرب وجهّز الرحلة.';
  }
}
