export const WEEK_MS = 7 * 86400000;
const story = /^(?:st1|fi1|ge1|fin0|k4s|k5s|k6s|ce1:[1-7])$/;
const world = /^(?:ws1|fiw1|tn1|kh1|ac1|k5w|pp1|sc1|tn_t:(?:[0-9]|1[0-5]))$/;
const common = /^(?:df|dfx|hs1|rd:(?:1|7|30))$/;
// Numeric beat positions (never free-form strings), internal chapter numbers, region w1.
const scene = /^(?:(?:bs|rt):([1-7]|w1):(?:[0-9]|[1-9][0-9])|(?:pf|p99):([1-7]|w1):[lmh]:(?:17|20|25|33|50|gt50)|cl:([1-7]|w1))$/;
export function isoWeek(time) {
  const date = new Date(time);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const year = date.getUTCFullYear();
  const week = 1 + Math.floor((date.getTime() - Date.UTC(year, 0, 1)) / WEEK_MS);
  return year + '-W' + String(week).padStart(2, '0');
}

export function allowedKey(mode, key) {
  if (mode !== 's' && mode !== 'w') return false;
  if ((mode === 's' ? story : world).test(key) || common.test(key)) return true;
  const match = scene.exec(key);
  const chapter = match && (match[1] || match[2] || match[3]);
  return !!chapter && ((mode === 'w') === (chapter === 'w1'));
}
