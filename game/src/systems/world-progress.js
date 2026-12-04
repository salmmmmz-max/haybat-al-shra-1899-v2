/** The world slice's local progress. An opening checkpoint is the NEXT playable stage.
 * The caller saves a successful transition before showing its notice. Repeated or stale
 * events cannot advance a stage, grant a second skill, or finish a second activity.
 */
import { freshCamp, readCamp, startCampActivity, finishCampActivity, syncCampSkills } from './camp-progress.js';
import { freshGuestNights, readGuestNights, guestStatus } from './guest-nights.js';
export { cloneProgress } from './camp-progress.js';
export const GUEST_NAMES = ['راكان', 'ناصر', 'عوّاد', 'سند'];
export const OPENING_STAGES = ['night', 'fire', 'name', 'pen', 'chase', 'trail', 'ridge', 'calm', 'ride', 'well', 'free'];

const SKILLS = { trail: 'firasa', ridge: 'combat', calm: 'riding' };
const TASKS = ['lookout', 'stray', 'sleep'];
const between = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

export function freshProgress() {
  return {
    day: 0, phase: 'night', stage: 'night', sip: null, hints: 0, rideCrest: false,
    skills: {}, standing: 0, tasks: [], taskDay: -1,
    stray: { active: null, last: null }, camp: freshCamp(), guest: freshGuestNights(),
  };
}

function dailyTasks(day) {
  if (day <= 1) return ['lookout', 'sleep'];
  if (day % 2 === 0) return ['stray', 'sleep'];
  return TASKS;
}

/** Call after changing day and before the same sleep save is written. */
export function refreshTasks(progress) {
  if (progress.stage !== 'free' || progress.taskDay === progress.day) return false;
  progress.tasks = dailyTasks(progress.day).map(id => ({ id, done: false }));
  progress.taskDay = progress.day;
  delete progress.guide;
  return true;
}

export function completeTask(progress, id) {
  if (progress.stage !== 'free' || progress.taskDay !== progress.day) return false;
  const row = progress.tasks.find(task => task.id === id);
  if (!row || row.done) return false;
  row.done = true;
  if (progress.guide === id) delete progress.guide;
  return true;
}

const OPENING_GOALS = {
  legacy: 'w.resume.legacy', night: 'w.resume.night', fire: 'w.resume.fire', name: 'w.resume.name', pen: 'w.resume.pen',
  chase: 'c1_chase.obj', trail: 'c1_trail.obj', ridge: 'c1_ridge.obj', calm: 'c1_calm.obj', ride: 'c1_calm.mount.obj', well: 'w_well.obj',
};

/** Read the next playable step from the normalized checkpoint, including an unfinished wrong turn. */
export function resumeGoal(progress) {
  if (progress.stage !== 'free') return OPENING_GOALS[progress.stage];
  const campRun = progress.camp?.active;
  if (campRun && campRun.id !== 'stray') return campRun.deferred ? 'w.camp.deferred' : 'w.resume.' + campRun.id;
  const run = progress.stray.active;
  if (run && !run.deferred) {
    if (run.wrong) return 'w.resume.fork';
    return ['w.resume.first', 'w.resume.second', 'w.stray.final'][run.leg];
  }
  if (progress.guide === 'lookout') return 'w.resume.lookout';
  if (progress.guide === 'sleep') return 'w.label.sleep';
  if (run?.deferred) return 'w.stray.deferred';
  const guest = guestStatus(progress);
  if (guest.endingReady) return 'w.guest.endingGoal';
  if (guest.ended) return 'w.guest.finishedGoal';
  const next = progress.tasks.find(task => !task.done);
  if (!next) return 'w.resume.free';
  return next.id === 'sleep' ? 'w.label.sleep' : 'w.resume.' + next.id;
}

/** Existing S1 worlds return directly to their saved camp until the player chooses the opening. */
export function beginLegacyOpening(data) {
  if (data.progress.stage !== 'legacy') return false;
  data.progress.stage = 'night';
  return true;
}

/** Pure transition. Sharing the previous snapshot until a relevant field changes lets the UI
 * consume precisely the value that will be saved; the stage itself is the award receipt.
 */
export function nextOpening(data, expectedStage, choice = {}) {
  const p = data.progress, at = OPENING_STAGES.indexOf(expectedStage);
  if (at < 0 || at >= OPENING_STAGES.length - 1 || p.stage !== expectedStage) return null;
  const progress = { ...p, stage: OPENING_STAGES[at + 1] };
  let character = data.character;
  if (expectedStage === 'fire') {
    if (choice.sip !== 'drink' && choice.sip !== 'half') return null;
    progress.sip = choice.sip;
  }
  if (expectedStage === 'name') {
    if (!GUEST_NAMES.includes(choice.name) || !between(choice.preset, 0, 2)) return null;
    character = { name: choice.name, preset: choice.preset };
    progress.phase = 'morning';
    progress.day = Math.max(1, p.day);
  }
  const skill = SKILLS[expectedStage];
  if (skill) progress.skills = { ...p.skills, [skill]: 1 };
  if (expectedStage === 'ride') { progress.standing = Math.max(p.standing, 1); progress.rideCrest = false; }
  if (progress.stage === 'free') refreshTasks(progress);
  return { ...data, character, progress };
}

export function advanceOpening(data, expectedStage, choice) {
  const next = nextOpening(data, expectedStage, choice);
  if (!next) return false;
  data.character = next.character;
  data.progress = next.progress;
  return true;
}

/** After free play starts, each round is an independent, locally recorded performance.
 * The caller chooses a seed for a new path; an active attempt always resumes its own seed.
 */
export function startStray(progress, seed, option = {}) {
  if (progress.stage !== 'free') return null;
  const stray = progress.stray;
  if (stray.active) return stray.active;
  if (!between(seed, 0, 0xffffffff) || stray.last?.seed === seed) return null;
  const run = startCampActivity(progress, 'stray', seed, option);
  if (!run) return null;
  stray.active = Object.assign(run, { routeVersion: 2, leg: 0, wrong: false });
  return stray.active;
}

/** Called on reaching the stranded camel after both forks. Four one-time deeds replace
 * repeatable XP; the original score fields remain on the returned result. */
export function finishStray(progress) {
  const stray = progress.stray, a = stray.active;
  if (!a || a.deferred || a.leg !== 2 || a.wrong) return null;
  const pending = progress.camp?.active;
  if (pending?.id !== 'stray' || !between(a.attemptId, 1, Number.MAX_SAFE_INTEGER) || pending.attemptId !== a.attemptId) return null;
  a.checkpoint = 2;
  const receipt = finishCampActivity(progress, { id: 'stray', attemptId: a.attemptId, completed: true,
    elapsed: a.elapsed, errors: a.errors, damage: a.damage || 0, assisted: !!a.assisted });
  if (!receipt) return null;
  stray.last = { seed: a.seed, errors: a.errors, elapsed: a.elapsed };
  stray.active = null;
  completeTask(progress, 'stray');
  return { ...stray.last, receipt };
}

function readAttempt(o, active) {
  if (!o || !between(o.seed, 0, 0xffffffff) || !between(o.errors, 0, Number.MAX_SAFE_INTEGER) ||
      !Number.isFinite(o.elapsed) || o.elapsed < 0 || o.elapsed > Number.MAX_SAFE_INTEGER) return null;
  const score = { seed: o.seed, errors: o.errors, elapsed: o.elapsed };
  if (!active) return score;
  // Old attempts covered four forks. Keep their time, mistakes and any pending wrong turn.
  const count = o.routeVersion == null ? 4 : 2;
  if (o.routeVersion != null && o.routeVersion !== 2) return null;
  if (!between(o.leg, 0, count) || typeof o.wrong !== 'boolean' || (o.leg === count && o.wrong)) return null;
  const run = { ...score, routeVersion: 2, leg: count === 4 ? Math.floor(o.leg / 2) : o.leg, wrong: o.wrong };
  if (o.deferred === true) run.deferred = true;
  return run;
}

/** Reconstruct only known slice fields from a checked v1 save. The original day, phase
 * and standing have already been restored by worldsave. Saves predating S2 use free roam.
 */
export function readSliceProgress(progress, src) {
  progress.stage = OPENING_STAGES.includes(src.stage) || src.stage === 'legacy' ? src.stage : 'legacy';
  progress.sip = ['drink', 'half'].includes(src.sip) ? src.sip : null;
  progress.hints = between(src.hints, 0, 3) ? src.hints : 0;
  progress.rideCrest = progress.stage === 'ride' && src.rideCrest === true;
  for (const skill of Object.values(SKILLS)) {
    if (between(src.skills?.[skill], 1, 5)) progress.skills[skill] = 1;
  }
  progress.camp = readCamp(src.camp) || freshCamp();
  progress.guest = readGuestNights(src.guest) || freshGuestNights();
  syncCampSkills(progress);
  if (progress.stage !== 'free') return;
  // Regenerate the available rows. A prior day's completions or an unknown task cannot
  // make today's board read "done"; a save from the opening may have no board yet.
  refreshTasks(progress);
  if (src.taskDay === progress.day && Array.isArray(src.tasks)) {
    for (const row of src.tasks.slice(0, TASKS.length)) {
      if (row?.done === true) completeTask(progress, row.id);
    }
  }
  if (src.taskDay === progress.day && (src.guide === 'lookout' || src.guide === 'sleep') &&
      progress.tasks.some(row => row.id === src.guide && !row.done)) progress.guide = src.guide;
  progress.stray.last = readAttempt(src.stray?.last, false);
  progress.stray.active = readAttempt(src.stray?.active, true);
  if (progress.stray.active && progress.stray.active.seed === progress.stray.last?.seed) progress.stray.active = null;
  const pending = progress.camp.active;
  if (pending?.id === 'stray') {
    // The trail is the canonical location/score checkpoint. Camp supplies the attempt
    // identity and tier; both references point at the same run again after JSON load.
    const trail = progress.stray.active;
    if (trail && trail.seed === pending.seed && (src.stray.active.attemptId == null || src.stray.active.attemptId === pending.attemptId)) {
      Object.assign(pending, trail);
      progress.stray.active = pending;
    } else progress.stray.active = progress.camp.active = null;
  } else if (progress.stray.active) {
    if (pending) progress.stray.active = null;
    else {
      // A v1 trail started before camp progression existed. Resume it unchanged and
      // award only when the player actually finishes this outstanding attempt.
      const trail = progress.stray.active;
      progress.stray.active = null;
      const run = startCampActivity(progress, 'stray', trail.seed);
      progress.stray.active = run && Object.assign(run, trail);
    }
  }
}
