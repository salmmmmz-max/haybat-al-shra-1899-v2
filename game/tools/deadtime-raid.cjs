#!/usr/bin/env node
/**
 * Dead time (EXCITEMENT §0.2): the longest stretch of a playtest run with no EVENT, per chapter.
 *   node tools/deadtime.cjs <log.json> [--max 90]
 * Prints ONE JSON line { longestGap, at, perChapter: { <chapter>: { longestGap, at, events, seconds } }, pass } — exit 1 when a gap
 * is over --max (when given). `at` = { chapter, from, to, before, after, beat } (sim seconds of the run).
 * Input: a playtest driver log (`log.states` [{ t, chapter, beat, mode, … }], optional `log.events` [{ t, kind, chapter, beat }]).
 * An event = danger, choice, discovery, combat, chase, scripted surprise — the driver records them from game events (combat:*,
 * raider:fire, rifle:fire, wolf:*, steady brace, choice, firasa:seen, a cinematic or a card starting, …). Without `log.events` the
 * state log stands in: entering a cinematic / card / choice counts. Gaps run from the chapter's first state to its last, so the
 * stretch before the first event and after the last one count too.
 * (p2_raid's own reader for tools/accept_raid.cjs logs: events [{ t, kind, chapter, beat }]. The general tool for the playtest
 * driver's logs is tools/deadtime.cjs.)
 */
const fs = require('fs');
const argv = process.argv.slice(2);
const file = argv.find(a => !a.startsWith('--'));
const max = argv.includes('--max') ? +argv[argv.indexOf('--max') + 1] : null;
if (!file) { console.error('usage: node tools/deadtime.cjs <log.json> [--max 90]'); process.exit(2); }
const log = JSON.parse(fs.readFileSync(file, 'utf8'));
const states = (log.states || []).slice();
if (log.final) states.push(log.final);
const evs = Array.isArray(log.events) ? log.events.slice()
  : states.filter((s, i) => i > 0 && s.mode !== states[i - 1].mode && /^(cine|card|choice)$/.test(s.mode)).map(s => ({ t: s.t, kind: 'mode:' + s.mode, chapter: s.chapter, beat: s.beat }));
const chapters = [...new Set(states.map(s => s.chapter).filter(c => c !== undefined && c !== null))];
const per = {};
let best = { longestGap: 0, at: null };
for (const ch of chapters) {
  const ss = states.filter(s => s.chapter === ch);
  const t0 = ss[0].t, t1 = ss[ss.length - 1].t;
  const ts = evs.filter(e => (e.chapter === undefined || e.chapter === ch) && e.t >= t0 && e.t <= t1).sort((a, b) => a.t - b.t);
  const marks = [{ t: t0, kind: 'chapter-start' }, ...ts, { t: t1, kind: 'chapter-end' }];
  let g = 0, at = null;
  for (let i = 1; i < marks.length; i++) {
    const d = marks[i].t - marks[i - 1].t;
    if (d > g) {
      g = d;
      const mid = ss.filter(s => s.t <= marks[i - 1].t + d / 2).pop() || ss[0];
      at = { chapter: ch, from: +marks[i - 1].t.toFixed(1), to: +marks[i].t.toFixed(1), before: marks[i - 1].kind, after: marks[i].kind, beat: mid.beat };
    }
  }
  per[ch] = { longestGap: +g.toFixed(1), at, events: ts.length, seconds: +(t1 - t0).toFixed(1) };
  if (g > best.longestGap) best = { longestGap: +g.toFixed(1), at };
}
const out = { file, longestGap: best.longestGap, at: best.at, perChapter: per };
if (max !== null) out.pass = best.longestGap <= max;
console.log(JSON.stringify(out));
process.exit(max !== null && !out.pass ? 1 : 0);
