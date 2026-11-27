/**
 * A/B switches of group p4_move (docs/AB-TESTS.md). One flag per item, read once from the page URL:
 *   ?ab=steer:cam,runacc:6,speedcam:off,pace:6.5
 * Defaults are the study's recommendations; anything unknown or malformed falls back to the default. Tests can also set
 * G.state.ab = { steer: 'cam', … } (it wins over the URL).
 *   steer     'tank' (M1-05: the stick's x turns her, its length picks the gait) | 'cam' (the old camera-relative steering)
 *   runacc    9 (today's walk → run speed-up, 1/s) | 6 (the diagnosis' softer surge, OSS-05)
 *   speedcam  'on' (M1-07: arm / FOV / lag by gait, dust, wind) | 'off' (today's fixed camera, no speed cues)
 *   pace      7.0 (M1-06 pace speed, m/s) | 6.5 (the alternative that strains less)
 */
const DEF = { steer: 'tank', runacc: 9, speedcam: 'on', pace: 7.0 };
let url = null;
function parse() {
  url = {};
  try {
    const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('ab') : null;
    if (q) for (const kv of q.split(',')) { const [k, v] = kv.split(':'); if (k && v !== undefined && k in DEF) url[k] = typeof DEF[k] === 'number' ? +v : v; }
  } catch { /* no URL: defaults */ }
}
/** the value of an A/B switch (G optional: G.state.ab overrides) */
export function ab(key, G) {
  if (G && G.state && G.state.ab && G.state.ab[key] !== undefined) return G.state.ab[key];
  if (!url) parse();
  const v = url[key];
  return v === undefined || (typeof DEF[key] === 'number' && !(v > 0)) ? DEF[key] : v;
}
export const AB_DEFAULTS = DEF;
