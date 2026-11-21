#!/usr/bin/env node
/**
 * Dead time in a playtest-driver run (docs/EXCITEMENT.md §0.2: no stretch > 90 s without an event, per chapter).
 *
 *   node tools/deadtime.cjs <log.json | run dir> [more …] [--chapter n] [--max 90] [--top 3] [--json]
 *
 * Reads the driver's log.json (.cache/playtest/driver.cjs --out <dir>) and prints, per chapter of each run, its length and the
 * longest gaps between EVENTS — "danger, choice, discovery, combat, chase or a scripted surprise" — with the beat where each gap
 * sits and the events that bound it. The chapter start and end are gap boundaries too (the first event must come early, and a
 * long quiet ending counts). With --max, exit 1 when any measured chapter has a gap above it.
 *
 * Events come from `log.events` (game events recorded by the driver; see EVENTS below). A chapter can mark its own authored
 * moments — a chase starting, a scripted surprise — with `G.events.emit('pace', { kind: 'chase'|'surprise'|'discovery'|…, id })`.
 * NOT events: dialogue, barks, cards, objectives, hints, beat starts, a plain use of the context button (talking, mounting, pulling —
 * a chapter marks the uses that ARE discoveries with 'pace'), and the automatic print clues of a trail (firasa:seen ids with '#':
 * walking a trail with the eye on is not a discovery every 12 m).
 * A log without `events` (an older driver) is measured from its state changes instead (objective / interaction / beat / mode —
 * approximate and lenient); the output says so.
 */
const fs = require('fs'), path = require('path');

/** event name → class (what makes it count) */
const EVENTS = {
  'wolf:telegraph': 'danger', 'wolf:lunge': 'danger', 'wolf:bite': 'danger', 'wolf:feint': 'danger', 'shot:impact': 'danger',
  'weather:gust': 'danger', 'combat:hit': 'danger', 'rifle:fire': 'danger',
  'combat:start': 'combat', 'combat:down': 'combat', 'wolf:repelled': 'combat', 'wolf:driven': 'combat',
  'choice:made': 'choice',
  'firasa:seen': 'discovery',
  'steady:start': 'test',
  'pace': 'authored',
};
const counts = e => EVENTS[e.ev] && !(e.ev === 'firasa:seen' && typeof e.k === 'string' && e.k.includes('#'));

const A = process.argv.slice(2);
const opt = { files: [], chapter: null, max: null, top: 3, json: false };
for (let i = 0; i < A.length; i++) {
  const a = A[i];
  if (a === '--chapter') opt.chapter = +A[++i]; else if (a === '--max') opt.max = +A[++i]; else if (a === '--top') opt.top = +A[++i];
  else if (a === '--json') opt.json = true; else opt.files.push(a);
}
if (!opt.files.length) { console.error('usage: deadtime.cjs <log.json|dir> [more] [--chapter n] [--max 90] [--top 3] [--json]'); process.exit(2); }

const label = e => (e ? e.ev + (e.k ? ':' + e.k : '') : '');

/** one run → { file, style, source, chapters: { n: { duration, events, longest, top } } } */
function measure(file) {
  const f = fs.statSync(file).isDirectory() ? path.join(file, 'log.json') : file;
  const log = JSON.parse(fs.readFileSync(f, 'utf8'));
  const states = log.states || [], hasEv = Array.isArray(log.events) && log.events.length > 0;
  const out = { file: f, style: log.args && log.args.style, source: hasEv ? 'events' : 'states (approximate: older driver log)', chapters: {} };
  // chapter spans from the state log (t of the first and last sample in each chapter; a chapter:end event closes it exactly)
  const span = {};
  for (const s of states) { if (s.chapter === undefined || s.chapter === null) continue; const c = span[s.chapter] || (span[s.chapter] = { t0: s.t, t1: s.t }); c.t1 = Math.max(c.t1, s.t); }
  if (log.final && log.final.chapter !== undefined && span[log.final.chapter]) span[log.final.chapter].t1 = Math.max(span[log.final.chapter].t1, log.final.t);
  let evs;
  if (hasEv) {
    for (const e of log.events) {
      const c = span[e.ch] || (span[e.ch] = { t0: e.t, t1: e.t });
      if (e.ev === 'beat:start' && e.t < c.t0) c.t0 = e.t;
      if (e.ev === 'chapter:end') c.t1 = e.t; else c.t1 = Math.max(c.t1, e.t);
    }
    evs = log.events.filter(counts);
  } else {
    // approximate: every new objective, a newly offered interaction, a beat change, a cinematic or a mount change
    evs = []; let prev = null;
    for (const s of states) {
      if (prev && prev.chapter === s.chapter) {
        const why = s.beat !== prev.beat ? 'beat' : (s.obj && s.obj !== prev.obj) ? 'objective' : (s.ia && s.ia !== prev.ia) ? 'interaction'
          : (s.mode === 'cine' && prev.mode !== 'cine') ? 'cine' : s.mounted !== prev.mounted ? 'mount' : null;
        if (why) evs.push({ t: s.t, ch: s.chapter, beat: s.beat, ev: why, k: s.obj || s.ia || undefined });
      }
      prev = s;
    }
  }
  for (const ch of Object.keys(span)) {
    if (opt.chapter !== null && +ch !== opt.chapter) continue;
    const { t0, t1 } = span[ch];
    const list = evs.filter(e => String(e.ch) === String(ch) && e.t >= t0 - 1e-6 && e.t <= t1 + 1e-6).sort((a, b) => a.t - b.t);
    const marks = [{ t: t0, ev: '(chapter start)', beat: null }, ...list, { t: t1, ev: '(chapter end)', beat: null }];
    const gaps = [];
    for (let i = 1; i < marks.length; i++) {
      const a = marks[i - 1], b = marks[i];
      const beat = a.beat || b.beat || (states.find(s => String(s.chapter) === String(ch) && s.t >= a.t) || {}).beat || null;
      gaps.push({ gap: +(b.t - a.t).toFixed(1), from: +a.t.toFixed(1), to: +b.t.toFixed(1), beat, after: label(a), before: label(b) });
    }
    gaps.sort((x, y) => y.gap - x.gap);
    out.chapters[ch] = { duration: +(t1 - t0).toFixed(1), events: list.length, longest: gaps[0] || null, top: gaps.slice(0, opt.top) };
  }
  return out;
}

const runs = opt.files.map(measure);
let worst = null;
for (const r of runs) for (const ch of Object.keys(r.chapters)) { const L = r.chapters[ch].longest; if (L && (!worst || L.gap > worst.gap)) worst = { ...L, chapter: +ch, file: r.file, style: r.style }; }
const pass = opt.max === null ? null : !worst || worst.gap <= opt.max;
if (opt.json) console.log(JSON.stringify({ runs, worst, max: opt.max, pass }));
else {
  for (const r of runs) {
    console.log(`${r.file}  [${r.style || '?'}]  source: ${r.source}`);
    for (const ch of Object.keys(r.chapters)) {
      const c = r.chapters[ch], L = c.longest;
      console.log(`  ch${ch}: ${c.duration} s (${(c.duration / 60).toFixed(1)} min), ${c.events} events — longest gap ${L ? L.gap : 0} s in ${L ? L.beat : '-'} (${L ? L.from : 0}→${L ? L.to : 0} s, after ${L ? L.after : '-'}, before ${L ? L.before : '-'})`);
      for (const g of c.top.slice(1)) console.log(`        next ${g.gap} s in ${g.beat} (${g.from}→${g.to}, after ${g.after}, before ${g.before})`);
    }
  }
  if (worst) console.log(`worst: ${worst.gap} s — ch${worst.chapter} ${worst.beat} [${worst.style}]${opt.max !== null ? (pass ? '  ≤ ' : '  > ') + opt.max + ' s' : ''}`);
}
process.exit(pass === false ? 1 : 0);
