/** The camp remembers deeds, not farmable XP. Each activity has two playable tiers;
 * finishing and mastering each tier are four permanent, one-time achievements. */
export const CAMP_IDS = ['stray', 'ride', 'guard'];
export const CAMP_SKILLS = { stray: 'firasa', ride: 'riding', guard: 'combat' };
const REWARDS = ['camel', 'sadu', 'seat', 'companion'];
const MAX = Number.MAX_SAFE_INTEGER;
const integer = (v, lo = 0, hi = MAX) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const finite = v => Number.isFinite(v) && v >= 0 && v <= MAX;
const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
const count = bits => (bits & 1) + ((bits >> 1) & 1) + ((bits >> 2) & 1) + ((bits >> 3) & 1);
const validBits = n => integer(n, 0, 15) && (!(n & 2) || (n & 1)) && (!(n & 4) || (n & 1)) && (!(n & 8) || (n & 4));

export const requiredCheckpoints = (id, tier) => id === 'ride' ? (tier === 2 ? 7 : 5) : id === 'guard' ? tier : 2;

export function freshCamp() {
  return { v: 1, nextAttempt: 1, activities: Object.fromEntries(CAMP_IDS.map(id => [id, { completed: 0, last: null, best: null }])),
    active: null, rewards: { camel: false, sadu: false, seat: false, companion: false }, journal: [] };
}

function earnedRewards(camp) {
  const a = camp.activities;
  return { camel: !!(a.ride.completed & 1), sadu: !!(a.ride.completed & 1), seat: !!(a.guard.completed & 1),
    companion: CAMP_IDS.every(id => a[id].completed & 1) };
}

function readResult(o, id) {
  if (!plain(o) || o.id !== id || !integer(o.attemptId, 1) || !integer(o.tier, 1, 2) || !integer(o.seed, 0, 0xffffffff) ||
      !finite(o.elapsed) || !integer(o.errors) || !integer(o.damage) || typeof o.completed !== 'boolean' ||
      typeof o.assisted !== 'boolean' || typeof o.clean !== 'boolean' || typeof o.awarded !== 'boolean' ||
      (o.clean && (!o.completed || o.errors || o.damage || o.assisted))) return null;
  return { id, attemptId: o.attemptId, tier: o.tier, seed: o.seed, variant: o.variant === 'bold' ? 'bold' : 'safe',
    elapsed: o.elapsed, errors: o.errors, damage: o.damage, assisted: o.assisted, completed: o.completed,
    clean: o.completed && o.clean, awarded: o.completed && o.awarded,
    reason: ['bites', 'timeout'].includes(o.reason) ? o.reason : null };
}

function readRun(o) {
  if (!plain(o) || !CAMP_IDS.includes(o.id) || !integer(o.attemptId, 1) || !integer(o.tier, 1, 2) ||
      !integer(o.seed, 0, 0xffffffff) || !integer(o.checkpoint, 0, requiredCheckpoints(o.id, o.tier)) ||
      !finite(o.elapsed) || !integer(o.errors) || !integer(o.damage) || typeof o.assisted !== 'boolean' ||
      (o.deferred != null && typeof o.deferred !== 'boolean')) return null;
  const run = { id: o.id, attemptId: o.attemptId, tier: o.tier, seed: o.seed,
    variant: o.variant === 'bold' ? 'bold' : 'safe', checkpoint: o.checkpoint,
    elapsed: o.elapsed, errors: o.errors, damage: o.damage, assisted: o.assisted, deferred: !!o.deferred };
  if (run.id === 'stray') {
    if (o.routeVersion !== 2 || !integer(o.leg, 0, 2) || typeof o.wrong !== 'boolean' || (o.leg === 2 && o.wrong)) return null;
    Object.assign(run, { routeVersion: 2, leg: o.leg, wrong: o.wrong });
  }
  return run;
}

/** Rebuild known fields. An invalid camp block is rejected as a whole by worldsave. */
export function readCamp(value) {
  if (value == null) return freshCamp();
  if (!plain(value) || value.v !== 1 || !integer(value.nextAttempt, 1) || !plain(value.activities)) return null;
  const camp = freshCamp(); camp.nextAttempt = value.nextAttempt;
  for (const id of CAMP_IDS) {
    const src = value.activities[id];
    if (!plain(src) || !validBits(src.completed)) return null;
    const row = camp.activities[id]; row.completed = src.completed;
    for (const field of ['last', 'best']) {
      if (src[field] != null) {
        row[field] = readResult(src[field], id);
        if (!row[field] || (field === 'best' && !row[field].completed)) return null;
        camp.nextAttempt = Math.max(camp.nextAttempt, row[field].attemptId + 1);
      }
    }
  }
  if (value.active != null) {
    camp.active = readRun(value.active);
    if (!camp.active || (camp.active.tier === 2 && !(camp.activities[camp.active.id].completed & 1)) ||
        camp.activities[camp.active.id].last?.attemptId >= camp.active.attemptId) return null;
    camp.nextAttempt = Math.max(camp.nextAttempt, camp.active.attemptId + 1);
  }
  if (!integer(camp.nextAttempt, 1)) return null;
  camp.rewards = earnedRewards(camp);
  if (Array.isArray(value.journal)) for (const entry of value.journal.slice(-8)) {
    if (!plain(entry) || !CAMP_IDS.includes(entry.id) || !integer(entry.attemptId, 1) || !integer(entry.tier, 1, 2) ||
        !integer(entry.day, 0, 999) || !integer(entry.rank, 1, 5)) continue;
    camp.journal.push({ id: entry.id, attemptId: entry.attemptId, tier: entry.tier, day: entry.day, rank: entry.rank,
      rewards: Array.isArray(entry.rewards) ? REWARDS.filter(key => entry.rewards.includes(key) && camp.rewards[key]) : [] });
  }
  return camp;
}

export function statusForActivity(progress, id) {
  if (!CAMP_IDS.includes(id)) return null;
  const camp = progress.camp || freshCamp(), row = camp.activities[id], bits = row.completed;
  const unlockedTier = bits & 1 ? 2 : 1;
  const active = camp.active?.id === id ? camp.active : null;
  const tier = active?.tier || unlockedTier;
  return { id, rank: 1 + count(bits), completed: bits, nextTier: unlockedTier, unlockedTier, tier,
    challenge: tier === 2 ? 'advanced' : 'basic', needsClean: !!(bits & (tier === 2 ? 4 : 1)) && !(bits & (tier === 2 ? 8 : 2)),
    achievements: { basic: !!(bits & 1), cleanBasic: !!(bits & 2), advanced: !!(bits & 4), cleanAdvanced: !!(bits & 8) },
    active, last: row.last, best: row.best, rewardKey: id === 'ride' ? 'camel' : id === 'guard' ? 'seat' : 'trail' };
}

export function campStatus(progress) {
  const camp = progress.camp || freshCamp(), activities = CAMP_IDS.map(id => statusForActivity(progress, id));
  const companionNeeded = activities.filter(s => !s.achievements.basic).map(s => s.id);
  return { activities, rewards: camp.rewards, journal: camp.journal, active: camp.active,
    companionDone: 3 - companionNeeded.length, companionNeeded };
}

/** JSON is also our save format. Restore the only shared reference before a transaction. */
export function cloneProgress(progress) {
  const copy = JSON.parse(JSON.stringify(progress));
  if (copy.camp?.active?.id === 'stray' && copy.stray?.active && copy.camp.active.attemptId === copy.stray.active.attemptId) {
    copy.camp.active = copy.stray.active;
  }
  return copy;
}

export function syncCampSkills(progress) {
  const camp = progress.camp;
  if (!camp) return;
  for (const id of CAMP_IDS) if (camp.activities[id].completed) progress.skills[CAMP_SKILLS[id]] = 1 + count(camp.activities[id].completed);
  camp.rewards = earnedRewards(camp);
  if (camp.rewards.companion) progress.standing = Math.max(progress.standing, 2);
}

export function startCampActivity(progress, id, seed, option = {}) {
  if (progress.stage !== 'free' || !CAMP_IDS.includes(id) || !integer(seed, 0, 0xffffffff)) return null;
  const camp = progress.camp || (progress.camp = freshCamp());
  if (camp.active) return camp.active.id === id ? camp.active : null;
  if (progress.stray?.active) return null;
  const tier = option?.tier ?? 1;
  if (!integer(tier, 1, 2) || tier > statusForActivity(progress, id).unlockedTier || !integer(camp.nextAttempt, 1, MAX - 1)) return null;
  const run = { id, attemptId: camp.nextAttempt++, tier, seed, variant: option?.variant === 'bold' ? 'bold' : 'safe',
    checkpoint: 0, elapsed: 0, errors: 0, damage: 0, assisted: false, deferred: false };
  camp.active = run;
  return run;
}

const better = (a, b) => !b || a.tier > b.tier || (a.tier === b.tier &&
  (Number(a.clean) > Number(b.clean) || (a.clean === b.clean &&
    (a.errors + a.damage < b.errors + b.damage || (a.errors + a.damage === b.errors + b.damage && a.elapsed < b.elapsed)))));

/** Called only on a completed checkpoint set or an explicit failed attempt. The caller
 * commits the returned progress before showing rewards; clones make failed storage reversible. */
export function finishCampActivity(progress, result) {
  const camp = progress.camp, run = camp?.active;
  if (!run || !plain(result) || progress.stage !== 'free' || run.deferred || result.attemptId !== run.attemptId ||
      result.id !== run.id || typeof result.completed !== 'boolean' ||
      (result.assisted != null && typeof result.assisted !== 'boolean') || (result.clean != null && typeof result.clean !== 'boolean')) return null;
  const elapsed = result.elapsed ?? run.elapsed, errors = result.errors ?? run.errors, damage = result.damage ?? run.damage;
  if (!finite(elapsed) || !integer(errors) || !integer(damage) || elapsed < run.elapsed || errors < run.errors || damage < run.damage) return null;
  if (result.completed && run.checkpoint < requiredCheckpoints(run.id, run.tier)) return null;
  const row = camp.activities[run.id];
  if (row.last?.attemptId >= run.attemptId) return null;
  const assisted = run.assisted || result.assisted === true;
  const clean = result.completed && result.clean !== false && !errors && !damage && !assisted;
  const bit = run.tier === 2 ? 4 : 1, prior = row.completed;
  if (result.completed) row.completed |= bit | (clean ? bit * 2 : 0);
  const awarded = row.completed !== prior;
  const record = { id: run.id, attemptId: run.attemptId, tier: run.tier, seed: run.seed, variant: run.variant,
    elapsed, errors, damage, assisted, completed: result.completed, clean, awarded,
    reason: result.completed ? null : result.reason === 'bites' || result.failure === 'bites' ? 'bites' : 'timeout' };
  row.last = record;
  if (record.completed && better(record, row.best)) row.best = { ...record };
  const previousRewards = camp.rewards;
  syncCampSkills(progress);
  const rewards = REWARDS.filter(key => camp.rewards[key] && !previousRewards[key]);
  const rank = 1 + count(row.completed);
  if (awarded) {
    camp.journal.push({ id: run.id, attemptId: run.attemptId, tier: run.tier, day: progress.day, rank, rewards });
    if (camp.journal.length > 8) camp.journal.shift();
  }
  const task = progress.tasks.find(t => t.id === run.id);
  if (record.completed && task) task.done = true;
  camp.active = null;
  return { ...record, rank, achievements: row.completed & ~prior, rewards };
}
