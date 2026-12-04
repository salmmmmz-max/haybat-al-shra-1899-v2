/** Three nights are story receipts, independent of the older unlimited day counter.
 * Callers mutate a clone and commit it before presenting a choice, morning or ending.
 * An old save starts at night one even if its free-roam day is already above three. */
const WATER = ['drink', 'fuhaid', 'calf'];
const plain = value => !!value && typeof value === 'object' && !Array.isArray(value);
const idle = p => p.stage === 'free' && !p.camp?.active && !p.stray?.active;

export function freshGuestNights() {
  return { v: 1, nights: 0, bucket: null, history: [], ended: false, replay: false };
}

export function readGuestNights(value) {
  if (value == null) return freshGuestNights();
  if (!plain(value) || value.v !== 1 || !Number.isInteger(value.nights) || value.nights < 0 || value.nights > 3 ||
      (value.bucket !== null && !WATER.includes(value.bucket)) || typeof value.ended !== 'boolean' ||
      typeof value.replay !== 'boolean' || !Array.isArray(value.history) || value.history.length !== value.nights ||
      (value.nights === 3 && value.bucket !== null) || (value.ended && value.nights !== 3)) return null;
  const guest = { v: 1, nights: value.nights, bucket: value.bucket, history: [], ended: value.ended, replay: value.replay };
  for (let i = 0; i < value.history.length; i++) {
    const entry = value.history[i];
    if (!plain(entry) || entry.night !== i + 1 || !WATER.includes(entry.choice)) return null;
    guest.history.push({ night: i + 1, choice: entry.choice });
  }
  return guest;
}

export function guestStatus(progress) {
  const g = progress.guest || freshGuestNights(), canSleep = idle(progress) && g.nights < 3 && !g.ended;
  return { nights: g.nights, night: Math.min(3, g.nights + 1), bucket: g.bucket, history: g.history,
    needsBucket: canSleep && g.bucket === null, canSleep, canAdvance: canSleep && g.bucket !== null,
    endingReady: idle(progress) && g.nights === 3 && !g.ended, ended: g.ended, replay: g.replay,
    shared: g.history.filter(entry => entry.choice !== 'drink').length,
    companion: !!progress.camp?.rewards.companion };
}

/** One decision per night, persisted before its reply. A repeated tap cannot change it. */
export function chooseBucket(progress, choice) {
  if (!WATER.includes(choice) || !guestStatus(progress).needsBucket) return false;
  (progress.guest || (progress.guest = freshGuestNights())).bucket = choice;
  return true;
}

/** The night scene has finished. The caller advances the calendar in the same save. */
export function advanceGuestNight(progress) {
  if (!guestStatus(progress).canAdvance) return false;
  const g = progress.guest;
  g.history.push({ night: ++g.nights, choice: g.bucket });
  g.bucket = null;
  return true;
}

export function finishGuestEnding(progress) {
  if (!guestStatus(progress).endingReady) return false;
  progress.guest.ended = true;
  return true;
}

/** Hospitality is replayable; the earned camel, seat, ranks, records and name remain.
 * The caller refreshes the daily board after this successful transition. */
export function replayGuestDays(progress) {
  if (!idle(progress) || !progress.guest?.ended) return false;
  progress.guest = { ...freshGuestNights(), replay: true };
  progress.day = 1; progress.phase = 'morning'; progress.tasks = []; progress.taskDay = -1;
  delete progress.guide;
  return true;
}
