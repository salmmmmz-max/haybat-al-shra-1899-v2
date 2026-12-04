#!/usr/bin/env node
/**
 * P6-SOUND audio checks. Exit 0 = pass. One JSON line { gate:'audio', pass, items } on stdout (verify_checks style), details on stderr.
 *   node tools/check_audio.cjs            files + static + events + first touch + fight (needs the dev harness: node tools/build.mjs --dev --harness)
 *   node tools/check_audio.cjs --files    per file (manifest audio): one-shots — onset ≤ 10 ms, ONE event (every one-shot; a sound that is
 *                                         several events by nature says so with `multi: "<why>"` in its source entry), the main event
 *                                         early (10 ms RMS within 6 dB of its max by 30 ms for impacts, gun, cues, UI, steps and camel
 *                                         pads, 60 ms for voices; `swell: "<why>"` exempts a sound that builds up by nature), last 20 ms
 *                                         ≤ −45 dB under the peak, loudness within ±1 LU of its category target (momentary max), true
 *                                         peak ≤ −1 dBTP, |DC| ≤ −60 dBFS, noise floor ≤ −55 dBFS (RMS of the 30 ms the sound hands to its
 *                                         fade-out), a pitched pluck (manifest hz) clearly pitched (YIN clarity ≥ 0.8) at its stored note
 *                                         (± 30 cents); loops / music — integrated loudness ±1 LU, true peak, no level jump at the loop
 *                                         point beyond the loop's own texture (≤ its 95th percentile + 1 dB) and no click (wrap step ≤ +6 dB
 *                                         over the loop's 99.9th-percentile sample step); music — loop body ≥ 60 s, its period exactly the
 *                                         matched region b − a (the beat runs on across the loop point) and, when the raw take is cached,
 *                                         b on the same point of the bar as a (onset-flux lag ≤ 30 ms)
 *   node tools/check_audio.cjs --static   src: no OscillatorNode anywhere, createBuffer only for the reverb impulse response
 *   node tools/check_audio.cjs --events   the REAL src/audio/audio.js in Chrome's OfflineAudioContext (the game graph: buses, reverb,
 *                                         limiter, master 0.9 / music 0.7 / sfx 1): every audit §2 event makes sound; the mix table
 *                                         (momentary max per event, integrated for beds and music) against the brief's targets
 *   node tools/check_audio.cjs --fight    the real game at the raid's wave 3 (harness play scene, ch 7 / r_wadi / wave 3, bot «fencer»),
 *                                         30 game-seconds ticked in lockstep with an OfflineAudioContext: limiter gain reduction ≤ 1 dB,
 *                                         no dropped voice (the quietest / oldest one is stolen instead), peak voices
 *   node tools/check_audio.cjs --gesture   trusted touch during loading in both game entries, with browser autoplay restrictions
 *   node tools/check_audio.cjs --review [--base COMMIT]  the listening set: game/.cache/sound-review/ — per event OLD (its audio engine and
 *                                         files) and NEW mp3s rendered through each version's own graph + index.json (≤ 12 MB)
 */
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const L = require('./audiolib.cjs');
const GAME = path.resolve(__dirname, '..'), PUB = path.resolve(GAME, '../app/public'), MAN = JSON.parse(fs.readFileSync(path.join(PUB, 'assets/manifest.json'), 'utf8'));
const SRC = JSON.parse(fs.readFileSync(path.join(GAME, 'assets.sources.json'), 'utf8'));
const A = process.argv.slice(2), flag = k => A.includes('--' + k), all = !['files', 'static', 'events', 'routing', 'gesture', 'fight', 'review'].some(flag);
const TARGET = { gun: -13, impact: -16, swing: -19, effort: -19, foot: -29, camel: -29, creature: -18, foley: -22, env: -21, body: -24, cue: -24, ui: -27, amb: -33, music: -26, sting: -23 };
const baseArg = A.indexOf('--base');
const BASE = baseArg < 0 ? (process.env.HS_AUDIO_BASE || '48fb1b54dc79d0a11960530f4a182dd0a446e69b') : A[baseArg + 1];
function playwright() { return process.env.HS_PLAYWRIGHT ? require(process.env.HS_PLAYWRIGHT) : require('./perf/_ws.cjs').playwright(); }
function launchOptions(args = []) {
  const extra = process.env.HS_CHROMIUM_ARGS ? JSON.parse(process.env.HS_CHROMIUM_ARGS) : [];
  return { args: [...extra, ...args], ...(process.env.HS_CHROMIUM_EXECUTABLE ? { executablePath: process.env.HS_CHROMIUM_EXECUTABLE } : {}) };
}
/** ms by which a one-shot's main event must have arrived (sync-critical categories; others build up by nature) */
const MAIN = { impact: 30, gun: 30, cue: 30, ui: 30, foot: 30, camel: 30, effort: 60 };
const items = {}; const log = (...a) => console.error(...a);

// ------------------------------------------------------------------------------------------------ files
function checkFiles() {
  const bad = [], cats = {}, rows = [];
  for (const [id, m] of Object.entries(MAN.audio)) {
    const f = path.join(PUB, 'assets', m.url), src = SRC.audio[id] || {}, isLoop = m.type === 'loop' || m.type === 'music';
    const p = L.decode(f, { ch: isLoop || m.type === 'sting' ? 2 : 1 }), l = L.loudness(p), tgt = src.lufs ?? TARGET[m.cat];
    const r = { id, cat: m.cat, target: tgt, tp: l.tp, fails: [] };
    if (l.tp > -1) r.fails.push('tp ' + l.tp);
    if (Math.abs(L.dc(p)) > 0.001) r.fails.push('dc ' + L.dc(p).toFixed(4));
    if (isLoop) {
      const s = Math.round(m.loopStart * p.sr), e = Math.round(m.loopEnd * p.sr), body = { sr: p.sr, ch: p.ch, data: p.data.map(c => c.subarray(s, e)) };
      const lb = L.loudness(body), seam = L.loopSeam(body); r.lu = lb.I; r.seam = seam;
      if (Math.abs(lb.I - tgt) > 1) r.fails.push('I ' + lb.I);
      if (seam.jumpDb > 1) r.fails.push(`seam jump ${seam.seamDb} dB (the loop's own 95th pct ${seam.naturalDb})`);
      if (seam.clickDb > 6) r.fails.push('seam click ' + seam.clickDb);
      if (m.type === 'music') {
        const reg = (m.info && m.info.region) || src.region; r.body = +(m.loopEnd - m.loopStart).toFixed(3);
        if (r.body < 60) r.fails.push(`loop body ${r.body} s < 60`);
        if (reg && Math.abs(r.body - (reg[1] - reg[0])) > 0.003) r.fails.push(`loop period ${r.body} s ≠ region ${(reg[1] - reg[0]).toFixed(3)} s (the beat jumps at the loop point)`);
        const raw = path.join(GAME, '.cache/raw/p6', src.take + '.mp3');
        if (reg && fs.existsSync(raw)) { r.lag = L.regionLag(L.decode(raw, { ch: 1 }), reg[0], reg[1]); if (Math.abs(r.lag.lagMs) > 30) r.fails.push(`loop end ${r.lag.lagMs} ms off the bar`); }
      }
    } else {
      r.lu = l.mmax; r.onset = L.onsetMs(p); r.events = L.events(p); r.main = L.mainMs(p); r.tail = L.tailRel(p, 20);
      const fade = Math.round((src.fade || 0.06) * p.sr); r.floor = +L.preFadeDb(p.data[0], p.sr, p.data[0].length - fade).toFixed(1);
      if (Math.abs(l.mmax - tgt) > 1) r.fails.push('Mmax ' + l.mmax);
      if (r.onset > 10) r.fails.push('onset ' + r.onset + ' ms');
      if (m.type === 'sfx' && !src.multi && r.events > 1) r.fails.push('events ' + r.events);
      if (m.type === 'sfx' && MAIN[m.cat] && !src.swell && r.main > MAIN[m.cat]) r.fails.push(`main event at ${r.main} ms (> ${MAIN[m.cat]})`);
      if (m.hz) { r.pitch = L.pitch(p); const c = Math.abs(1200 * Math.log2(r.pitch.hz / m.hz)); if (r.pitch.clarity < 0.8 || c > 30) r.fails.push(`pitch ${r.pitch.hz} Hz clarity ${r.pitch.clarity} (stored ${m.hz})`); }
      if (r.tail > -45) r.fails.push('tail ' + r.tail);
      if (m.type === 'sfx' && r.floor > -55) r.fails.push('floor ' + r.floor);
    }
    (cats[m.cat] ||= []).push({ value: r.lu, target: tgt });
    rows.push(r); if (r.fails.length) bad.push(id + ': ' + r.fails.join(', '));
  }
  // A documented per-file target expresses intentional distance/weight. Compare
  // normalization error, not the authored difference between those targets.
  const spread = Object.fromEntries(Object.entries(cats).map(([k, v]) => [k, { n: v.length, min: Math.min(...v.map(x => x.value)), max: Math.max(...v.map(x => x.value)), targets: [...new Set(v.map(x => x.target))], residualMin: Math.min(...v.map(x => x.value - x.target)), residualMax: Math.max(...v.map(x => x.value - x.target)), target: TARGET[k] }]));
  for (const [k, s] of Object.entries(spread)) if (s.residualMax - s.residualMin > 2) bad.push(`category ${k}: normalization-error spread ${(s.residualMax - s.residualMin).toFixed(2)} LU > ±1`);
  items.files = { pass: bad.length === 0, n: rows.length, bad: bad.slice(0, 40), nBad: bad.length, spread };
  fs.mkdirSync(path.join(GAME, '.cache/sound-review'), { recursive: true });
  fs.writeFileSync(path.join(GAME, '.cache/sound-review/files.json'), JSON.stringify(rows, null, 1));
  log(`files: ${rows.length}, failing ${bad.length}`); bad.slice(0, 40).forEach(b => log('  ' + b));
}

// ------------------------------------------------------------------------------------------------ static
function checkStatic() {
  const bad = [], walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []));
  for (const f of walk(path.join(GAME, 'src'))) {
    const s = fs.readFileSync(f, 'utf8'), rel = path.relative(GAME, f);
    if (/createOscillator|new OscillatorNode/.test(s)) bad.push(rel + ': oscillator');
    s.split('\n').forEach((line, i) => { if (/createBuffer\(/.test(line) && !/ir = ctx\.createBuffer\(/.test(line)) bad.push(`${rel}:${i + 1}: createBuffer (only the reverb IR may be built in code)`); });
    if (/audio\/audio\.js$/.test(f) && /noise|burst\(|tone\(/.test(s.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''))) bad.push(rel + ': noise/burst/tone left');
  }
  items.static = { pass: bad.length === 0, bad };
  log('static: ' + (bad.length ? bad.join('; ') : 'no oscillator / noise source in src'));
}

// ------------------------------------------------------------------------------------------------ the game graph in Chrome
/** every audit §2 event: [key, Arabic label, brief category for the mix table | null, trigger code (A, G, E) run at the window start,
 *  window seconds]. Code runs in the page; E = G.events.emit; 'U(dt)' setup runs every tick (moving walkers, combat state). */
const EVENTS = [   // (P7-TIMING: motion sounds are triggered by the contacts the actors announce — K(kind, {hero, in, x, z, clip, layer, model}); a key
                   // starting with '_' is expected silent: its sound moved to a contact or was dropped as having no motion)
  ['_lead', 'بداية', null, '', 1],
  ['step_sand_walk', 'خطوة على الرمل (مشي)', 'foot', "E('player:step',{surface:'sand',run:false,foot:'L'})"],
  ['step_sand_run', 'خطوة على الرمل (جري)', 'foot', "E('player:step',{surface:'sand',run:true,foot:'R'})"],
  ['step_soft', 'خطوة على رمل ناعم', 'foot', "E('player:step',{surface:'soft',run:false,foot:'L'})"],
  ['step_soft_run', 'ركض على رمل ناعم', 'foot', "E('player:step',{surface:'soft',run:true,foot:'R'})"],
  ['step_gravel', 'خطوة على حصى', 'foot', "E('player:step',{surface:'gravel',run:false,foot:'R'})"],
  ['step_gravel_run', 'ركض على حصى', 'foot', "E('player:step',{surface:'gravel',run:true,foot:'L'})"],
  ['camel_walk', 'خف الجمل (مشي)', 'camel', "E('player:step',{camel:true,run:false})"],
  ['camel_run', 'خف الجمل (عدو)', 'camel', "E('player:step',{camel:true,run:true})"],
  ['camel_gravel_walk', 'خف الناقة والحصى (مشي)', null, "E('player:step',{camel:true,run:false,surface:'gravel'})"],
  ['camel_gravel_run', 'خف الناقة والحصى (عدو)', null, "E('player:step',{camel:true,run:true,surface:'gravel'})"],
  ['npc_steps', 'خطوات رفيق يمشي قريبًا', null, "W('npc',4,1.4)", 3],
  ['raider_steps', 'خطوات غازٍ يجري', null, "W('raider',6,4.5)", 3],
  ['wolf_paws', 'أقدام الذئب', null, "W('wolf',5,3)", 3],
  ['mount', 'الركوب على الناقة', null, "K('mount',{hero:1})"],
  ['dismount', 'النزول عن الناقة', null, "K('land',{hero:1})"],
  ['knockdown', 'السقوط أرضًا', 'impact', "E('player:knockdown',{});K('fall',{hero:1,in:0.45})"],
  ['rush_gallop', 'هواء الركض بالناقة', 'amb', "R(1)", 6],
  ['swing', 'ضربة ضاري بالسيف', 'swing', "G.sys.combat={active:true,player:{poise:100,state:'strike'}};E('combat:swing',{combo:1});K('swing',{hero:1,clip:'slash',in:0.18})"],
  ['swing_combo3', 'الضربة الثالثة', 'swing', "G.sys.combat={active:true,player:{poise:100,state:'strike'}};E('combat:swing',{combo:3});K('swing',{hero:1,clip:'thrust',in:0.2})"],
  ['strike', 'ضربة الخصم', 'swing', "G.sys.combat={active:true,player:{poise:100,state:'idle'}};K('swing',{clip:'slash',x:1.8,z:3})"],
  ['_telegraph', 'تهيؤ الخصم للحركة (بلا صفير مصطنع)', null, "E('combat:telegraph',{foe:F(3),kind:'slash'})"],
  ['charge', 'صيحة هجوم القائد', null, "E('combat:telegraph',{foe:F(4),kind:'charge'});E('combat:shout',{foe:F(4)})"],
  ['_feint', 'خدعة الخصم (بلا صفير مصطنع)', null, "E('combat:feint',{foe:F(3)})"],
  ['hit_player', 'إصابة ضاري', 'impact', "E('combat:hit',{on:'player',kind:'hit',foe:F(2)})"],
  ['hit_foe', 'إصابة الخصم', 'impact', "E('combat:hit',{on:'r1',kind:'hit',foe:F(2)})"],
  ['counter', 'الضربة المضادة', 'impact', "E('combat:hit',{on:'r1',kind:'counter',foe:F(2)})"],
  ['block', 'صدّ', 'impact', "E('combat:hit',{on:'player',kind:'block',foe:F(2)})"],
  ['parry', 'ردّ السيف (تصادم)', 'impact', "E('combat:parry',{foe:F(2)})"],
  ['dodge', 'تنحٍّ', 'swing', "E('combat:dodge',{x:0,z:0})"],
  ['evade', 'تفادٍ', null, "E('combat:evade',{perfect:false})"],
  ['evade_perfect', 'تفادٍ متقن', null, "E('combat:evade',{perfect:true})"],
  ['_whiff', 'ضربة في الهواء (P7: صوت الضربة نفسه — لا عيّنة ثانية)', null, "E('combat:whiff',{by:'player'})"],
  ['bodyfall', 'سقوط جسد (لحظة ارتطام الورك)', 'impact', "K('fall',{x:2,z:3,in:0.1})"],
  ['fight_knockdown', 'سقوط ضاري في القتال', 'impact', "E('combat:knockdown',{knockdowns:1});K('fall',{hero:1,in:0.75})"],
  ['low_poise', 'نبض القلب عند ضعف الثبات', null, "G.sys.combat={active:true,player:{poise:20,state:'idle'}}", 4],
  ['enemy_down', 'سقوط الخصم', null, "E('combat:down',{foe:F(4)})"],
  ['enemy_yield', 'استسلام الخصم (وسقوط سيفه)', null, "E('combat:yield',{foe:F(4)});K('drop',{x:2.4,z:4,in:0.35})"],
  ['_enemy_flee', 'قرار الفرار قبل أول وطأة', null, "E('combat:flee',{foe:F(5)})"],
  ['riposte', 'نافذة الضربة المضادة', null, "E('combat:riposte',{foe:F(2)})"],
  ['qte_glint', 'لمعة القتال القريب', null, "E('combat:qte',{glint:true})"],
  ['_qte_ok', 'نجاح القتال القريب (P7: الركلة / الطعنة على لحظتهما — kick / stab)', null, "E('combat:qte',{ok:true})"],
  ['_sword_draw', 'سلّ السيف (P7: أُسقط — لا حركة سلّ)', null, "E('combat:start',{id:'t',weapon:'sword'})"],
  ['victory', 'لحن النصر (خرج المحرك بمسار العيّنات؛ البث له فحص مستقل)', null, "E('combat:start',{id:'t',weapon:'sword'});await D();E('combat:end',{id:'t',result:'won',weapon:'sword'})", 9],
  ['jambiya', 'سلّ الجنبية', null, "G.state.flags.jambiya=true;E('wolf:grapple',{x:1,z:1})"],
  ['rifle_aim', 'التصويب بالبندق (الأخمص على الكتف)', null, "K('handle',{hero:1,in:0.53})"],
  ['rifle_fire', 'طلقة ضاري', 'gun', "E('rifle:fire',{hit:true,x:0,z:20})"],
  ['reload', 'تعبئة البندق', null, "K('reload',{hero:true,clip:'reload'})", 3],
  ['raider_fire', 'طلقة غازٍ وصفير الرصاصة', null, "E('raider:fire',{x:25,z:30,tx:0,tz:0})"],
  ['shot_impact', 'رصاصة في الرمل', null, "E('shot:impact',{x:2,z:4})"],
  ['ch5_shot', 'طلقة الفصل الخامس', null, "A.sfx('sfx_shot',{at:{x:20,z:30}})"],
  ['wolf_telegraph', 'زمجرة الذئب', 'creature', "E('wolf:telegraph',{x:4,z:4,wolf:{full:true}})"],
  ['wolf_lunge', 'وثبة الذئب (فتح الفك)', null, "K('bark',{x:3,z:3,model:'wolf',in:0.26})"],
  ['_wolf_feint', 'خدعة الذئب (P7: يتراجع منكمشًا — لا زمجرة)', null, "E('wolf:feint',{x:4,z:4})"],
  ['_wolf_whiff', 'ضربة الشعلة في الهواء (P7: صوت الشعلة مرة واحدة)', null, "E('wolf:whiff',{x:2,z:2})"],
  ['wolf_repelled', 'صدّ الذئب بالشعلة', null, "G.actors.player.item='torch';E('wolf:repelled',{x:2,z:2})"],
  ['wolf_staff_hit', 'ضربة العصا عند صدّ الذئب', null, "G.actors.player.item='staff';E('wolf:repelled',{x:2,z:2})"],
  ['wolf_kick_repelled', 'صدّ الذئب بالركلة (دون ضربة عصا)', null, "G.actors.player.item='staff';E('wolf:repelled',{x:2,z:2,kick:true});K('kick',{hero:1,in:0.07})"],
  ['wolf_bite', 'عضة الذئب (إطباق الفك)', null, "E('wolf:bite',{x:2,z:2,target:'other'});K('bite',{x:2,z:2,model:'wolf',in:0.19})"],
  ['wolf_grapple', 'اشتباك الذئب', null, "E('wolf:grapple',{x:1,z:1})"],
  ['wolf_driven', 'طرد الذئب', null, "E('wolf:driven',{x:5,z:5})"],
  ['howl', 'عواء الذئب', null, "A.sfx('sfx_howl',{at:{x:40,z:-60}})", 5],
  ['torch_swing', 'تلويح الشعلة', null, "G.actors.player.item='torch';K('swing',{hero:1,clip:'torch',layer:'overlay',in:0.195})"],
  ['camel_bellow', 'رغاء الجمل', null, "A.sfx('sfx_camel',{at:{x:5,z:5}})", 3],
  ['camels_panic', 'هلع الإبل', null, "A.sfx('sfx_camels_panic',{at:{x:15,z:10}})", 4],
  ['calf', 'حنين الحوار', null, "A.sfx('sfx_calf',{at:{x:6,z:6}})"],
  ['qata', 'سرب القطا', null, "A.sfx('sfx_qata',{at:{x:8,z:-10}})", 4],
  ['bell', 'جرس الوضحا', null, "A.sfx('sfx_bell',{at:{x:4,z:4}})"],
  ['wind', 'ريح هادئة', 'amb', "A.ambience({wind:0.3})", 6],
  ['wind_strong', 'ريح قوية', 'amb', "A.ambience({wind:1})", 6],
  ['storm', 'عاصفة رملية', 'amb', "A.ambience({wind:1,storm:1})", 6],
  ['gust_warn', 'نذير الهبّة', null, "E('weather:gustWarn',{in:2})", 3],
  ['gust', 'هبّة ريح', null, "E('weather:gust',{strength:1,duration:2})", 3],
  ['fire', 'نار المخيم', 'amb', "A.ambience({fire:1})", 6],
  ['night', 'ليل الصحراء', 'amb', "A.ambience({night:1})", 6],
  ['rain', 'مطر الفصل الخامس', 'amb', "A.ambience({rain:null});G.world.weather.rainLevel=0.5", 6],
  ['thunder', 'رعد', null, "A.sfx('sfx_thunder')", 5],
  ['pulley', 'بكرة البئر', null, "A.sfx('sfx_pulley')", 3],
  ['water', 'ماء', null, "A.sfx('sfx_water',{at:{x:2,z:2}})"],
  ['drink', 'الشرب من القربة', null, "E('survival:drink',{})"],
  ['firasa_pad', 'نغمة الفراسة', null, "G.sys.firasa.amount=1", 5],
  ['firasa_ping', 'نقرة الفراسة', null, "E('firasa:ping',{bearing:90})"],
  ['firasa_seen', 'اكتشاف جرّة', null, "E('beat:start',{});E('firasa:seen',{id:'camel#0',group:'camel'})"],
  ['_same_trail', 'طبعات أخرى من الجرّة نفسها', null, "E('firasa:seen',{id:'camel#1',group:'camel'});E('firasa:seen',{id:'camel#2',group:'camel'})"],
  ['new_trail', 'اكتشاف جرّة ثانية', null, "E('firasa:seen',{id:'wolf#0',group:'wolf'})"],
  ['next_beat_trail', 'نفس الجرّة في مهمة جديدة', null, "E('beat:start',{});E('firasa:seen',{id:'camel#0',group:'camel'})"],
  ['star_found', 'العثور على نجم', null, "E('stars:found',{})"],
  ['objective_done', 'إنجاز هدف', null, "E('objective:done',{})"],
  ['steady', 'الثبات (نبض ودرجات)', null, "E('steady:start',{});E('steady:progress',{p:0.6});E('steady:stage',{})", 4],
  ['steady_ok', 'نجاح الثبات', null, "E('steady:start',{});E('steady:end',{ok:true})", 3],
  ['steady_fail', 'فشل الثبات', null, "E('steady:start',{});E('steady:end',{ok:false})", 3],
  ['thirst40', 'العطش ٤٠', null, "E('survival:level',{step:40})"],
  ['thirst30', 'العطش ٣٠', null, "E('survival:level',{step:30})"],
  ['thirst15', 'العطش ١٥ (نبض)', null, "E('survival:level',{step:15})", 4],
  ['breath', 'نفَس العطشان', null, "E('survival:breath',{thirst:18})", 3],
  ['collapse', 'الانهيار (سقوطه: ارتطام الورك)', 'impact', "E('survival:collapse',{});E('player:knockdown',{});K('fall',{hero:1,in:0.45})", 3],
  ['beat_fail', 'فشل المقطع', null, "E('beat:fail',{})"],
  ['card', 'بطاقة الفصل', null, "E('card:show',{})"],
  ['thump', 'ضربة سينمائية', null, "A.thump(0.9)"],
  ['ui_tap', 'لمس زر القائمة', 'ui', "A.ui('tap')"],
  ['ui_confirm', 'تأكيد الاختيار', 'ui', "E('choice:made',{})"],
  ['ui_hint', 'تلميح', 'ui', "E('hint:show',{})"],
  ['ui_blip', 'بداية الحوار', 'ui', "E('dialogue:open',{})"],
  ['_subtitle', 'تتابع السطور في الحوار', null, "E('dialogue:line',{i:1});E('dialogue:line',{i:2})"],
  ['ui_back', 'رجوع', 'ui', "A.ui('back')"],
  ['music_march', 'موسيقى المسير', 'music', "A.music('music_march',{fade:0.05})", MUSICW('music_march')],
  ['music_night', 'موسيقى الليل', 'music', "A.music('music_night',{fade:0.05})", MUSICW('music_night')],
  ['music_haya', 'موسيقى الحيا', 'music', "A.music('music_haya',{fade:0.05})", MUSICW('music_haya')],
  ['music_chase', 'موسيقى المطاردة', 'music', "A.music('music_chase',{fade:0.05})", MUSICW('music_chase')],
  ['music_coldopen', 'موسيقى الافتتاح', 'music', "A.music('music_coldopen',{fade:0.05})", MUSICW('music_coldopen')],
  ['music_battle', 'موسيقى القتال', 'music', "A.music('music_battle',{fade:0.05})", MUSICW('music_battle')],
  ['camel_kneel', 'بروك الناقة (رغاء، الركب، الخلف)', null, "K('groan',{model:'camel',x:3,z:2});K('knee',{model:'camel',x:3,z:2,in:0.45});K('hind',{model:'camel',x:3,z:2,in:1.0})", 3],
  ['camel_rise', 'نهوض الناقة', null, "K('grunt',{model:'camel',x:3,z:2});K('push',{model:'camel',x:3,z:2,in:0.12,foot:'H'});K('push',{model:'camel',x:3,z:2,in:0.55,foot:'F'})", 3],
  ['shove', 'دفعة القائد (بلا نصل)', 'impact', "G.sys.combat={active:true,player:{poise:100,state:'idle'}};E('combat:hit',{on:'player',kind:'hit',foe:{pos:{x:1,z:1},pattern:'charge'}})"],
  ['kick', 'ركلة ضاري (فوز القتال القريب)', null, "K('kick',{hero:1,in:0.07})"],
  ['stab', 'طعنة الجنبية (فوز القتال القريب)', null, "K('swing',{hero:1,clip:'thrust',layer:'overlay',in:0.41})"],
  ['staff_swing', 'تلويح العصا', null, "G.actors.player.item='staff';K('swing',{hero:1,clip:'torch',layer:'overlay',in:0.195})"],
  ['camel_breath', 'نفَس الناقة القريبة', null, "K('breath',{model:'camel',x:2,z:1})", 3],
  ['saddle_stride', 'حركة السرج مع الركوب', null, "const c={id:'review_camel',pos:{x:2,z:1}};G.actors.player.mounted=c;K('saddleRoll',{actor:c,model:'camel',x:2,z:1})"],
  ['bell_stride', 'جرس الناقة مع حركة الرقبة', null, "const c={id:'review_camel',pos:{x:2,z:1}};G.actors.player.mounted=c;K('bellSwing',{actor:c,model:'camel',x:2,z:1})"],
  ['drink_swallow', 'بلع جرعة ماء', null, "G.sys.world={progress:{sip:'full'}};K('swallow',{hero:1})"],
  ['drink_sip', 'بلع نصف جرعة ماء', null, "G.sys.world={progress:{sip:'half'}};K('swallow',{hero:1})"],
];
function MUSICW(id) { const m = MAN.audio[id]; return m ? Math.ceil(m.loopEnd - m.loopStart + 2.5) : 20; }
const MIXT = { gun: [-14, 2], impact: [-17, 2], swing: [-20, 2], foot: [-30, 3], camel: [-30, 3], amb: [-34, 3], music: [-30, 2], ui: [-28, 3] };

function bundle(srcRoot) {
  const esbuild = require(path.join(GAME, 'node_modules/esbuild'));
  const r = esbuild.buildSync({ stdin: { contents: `export { createAudio } from './audio/audio.js'; export { createEvents } from './core/events.js';`, resolveDir: srcRoot }, bundle: true, format: 'iife', globalName: '__AE', write: false });
  return r.outputFiles[0].text;
}
function oldTree() {
  const commit = execFileSync('git', ['rev-parse', '--verify', `${BASE}^{commit}`], { cwd: GAME, encoding: 'utf8' }).trim();
  const dir = path.join(GAME, '.cache', 'sound-old-' + commit.slice(0, 12));
  for (const d of ['src/audio', 'src/core', 'audio']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const show = p => execFileSync('git', ['show', `${commit}:${p}`], { cwd: GAME, maxBuffer: 1 << 28 });
  // Modern baselines lazy-load motion.js. Copy both directories instead of silently
  // disabling every contact sound or reusing cached assets from a different revision.
  const paths = execFileSync('git', ['ls-tree', '-r', '--name-only', commit, '--', 'game/src/audio', 'game/src/core'], { cwd: GAME, encoding: 'utf8' }).trim().split('\n');
  for (const p of paths) { const f = path.join(dir, p.slice(5)); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, show(p)); }
  const man = JSON.parse(show('app/public/assets/manifest.json'));
  for (const id of Object.keys(man.audio)) { const f = path.join(dir, 'audio', id + '.mp3'); if (!fs.existsSync(f)) fs.writeFileSync(f, show('app/public/assets/' + man.audio[id].url)); }
  return { src: path.join(dir, 'src'), man, audioDir: path.join(dir, 'audio'), commit };
}
/** in-page: build a G mock around an OfflineAudioContext, run the engine, trigger each event in its own window, return Int16 PCM */
const PAGE = async ({ man, files, evs, gap, old }) => {
  const SR = 44100, dt = 1 / 60;
  const bytes = {}; for (const [id, b64] of Object.entries(files)) { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); bytes[id] = u; }
  const total = evs.reduce((a, e) => a + (e[4] || gap), 0) + 1.5;
  const ctx = new OfflineAudioContext(2, Math.ceil(SR * total), SR);
  // A gain measurement starts with its asset ready. The offline clock can otherwise run
  // seconds ahead of an MP3 decode and measure missing samples as a quieter track.
  const decoding = [], bufferIds = new WeakMap(), voices = [], errors = [], decode = ctx.decodeAudioData.bind(ctx);
  ctx.decodeAudioData = (...args) => {
    const raw = new Uint8Array(args[0]);
    const id = Object.keys(bytes).find(k => bytes[k].length === raw.length && bytes[k].every((v, i) => v === raw[i]));
    const promise = decode(...args).then(b => { if (id) bufferIds.set(b, id); return b; });
    decoding.push(promise);
    return promise;
  };
  const sources = ctx.createBufferSource.bind(ctx);
  ctx.createBufferSource = () => {
    const src = sources(), start = src.start.bind(src), stop = src.stop.bind(src);
    let rec = null;
    src.start = (when = 0, offset = 0, duration) => {
      rec = { id: bufferIds.get(src.buffer) || null, cue: src.hsCue || null, when: when || ctx.currentTime, offset, duration: duration ?? null, rate: src.playbackRate.value, loop: src.loop };
      voices.push(rec); return duration === undefined ? start(when, offset) : start(when, offset, duration);
    };
    src.stop = when => { if (rec) rec.stop = when === undefined ? ctx.currentTime : when; return stop(when); };
    return src;
  };
  const D = async () => { while (decoding.length) await Promise.allSettled(decoding.splice(0)); };
  Object.defineProperty(ctx, 'state', { get: () => 'running' });
  const resume = OfflineAudioContext.prototype.resume.bind(ctx); ctx.resume = () => Promise.resolve();
  let comp = null; const cc = ctx.createDynamicsCompressor.bind(ctx); ctx.createDynamicsCompressor = () => (comp = cc());
  window.AudioContext = function () { return ctx; };
  let seed = 7; const lcg = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const { createAudio, createEvents } = window.__AE;
  const events = createEvents();
  const G = { events, assets: { manifest: man, audioData: id => (bytes[id] ? bytes[id].slice(0).buffer : null) },
    camera: { position: { x: 0, y: 1.6, z: 0 } }, actors: { cam: { yaw: 0 }, player: { mounted: false, pos: { x: 0, z: 0 } }, npcs: { all: [] }, raiders: { all: [] }, camels: { all: [] }, wolves: { pack: [] } },
    state: { mode: 'play', flags: {} }, time: { frame: 1, now: 0 }, save: { settings: { master: 0.9, music: 0.7, sfx: 1, voice: 1 } }, vrng: { next: lcg },
    world: { weather: { wind: { strength: 0.3 }, visibility: Infinity, rainLevel: 0, stormLevel: 0, gusting: false }, sky: { uniforms: { uNight: { value: 0 } } }, props: { fires: [] } },
    sys: { firasa: { amount: 0 }, survival: { thirst: 100 }, combat: null } };
  const Au = createAudio(G); G.audio = Au; Au.trace = true; Au.unlock(); Au.setVolumes(G.save.settings);
  await D();
  await Au.installMotion?.();
  if (!old) Au.ambience({ wind: 0, storm: 0, fire: 0, night: 0, rain: 0 }); else Au.ambience({ wind: 0, storm: 0, fire: 0, night: 0 });
  const E = (n, p) => events.emit(n, p), F = d => ({ pos: { x: d * 0.6, z: d } });
  // P7-TIMING: anim:contact as the actors announce it (hero = the player's actor; others an actor at x, z) — a walker steps on its stride
  const PA = {}; G.actors.player.actor = PA;
  const K = (kind, o = {}) => { if (old) return; const inS = o.in || 0; events.emit('anim:contact', { actor: o.hero ? PA : (o.actor || F), kind, foot: o.foot || 'L', clip: o.clip || '', layer: o.layer || 'base', in: inS, at: G.time.now + inS, x: o.x === undefined ? 2 : o.x, z: o.z === undefined ? 3 : o.z, model: o.model || 'raider' }); };
  let walk = null; const W = (kind, d, v) => { const a = { pos: { x: -6, z: d }, root: { visible: true }, x: -6, z: d, hidden: false }; walk = { a, v, kind, acc: 0 }; if (kind === 'wolf') G.actors.wolves.pack.push(a); else if (kind === 'raider') G.actors.raiders.all.push(a); else G.actors.npcs.all.push(a); };
  const R = v => { Object.assign(G.actors.player, { mounted: true, rideGait: 'gallop', windRush: v }); };
  const reset = () => { G.sys.combat = null; G.actors.player.item = null; G.sys.firasa.amount = 0; G.world.weather.rainLevel = 0; G.state.flags = {}; Object.assign(G.actors.player, { mounted: false, windRush: 0 }); G.actors.npcs.all.length = 0; G.actors.raiders.all.length = 0; G.actors.wolves.pack.length = 0; walk = null;
    Au.ambience(old ? { wind: 0, storm: 0, fire: 0, night: 0 } : { wind: 0, storm: 0, fire: 0, night: 0, rain: 0 }); Au.music(null, { fade: 0.05 }); Au.heartbeat(0); events.emit('state:mode', { mode: 'title' }); G.state.mode = 'play'; };
  const windows = []; let t = 0.5; for (const e of evs) { windows.push([t, e[4] || gap]); t += e[4] || gap; }   // 0.5 s lead-in
  let wi = -1, k = 0, grMin = 0; const grW = evs.map(() => 0);
  let rejectClock;
  const clockFailure = new Promise((_, reject) => { rejectClock = reject; });
  const step = async () => {
    const now = k * dt;
    const nwi = windows.findIndex(([s, d]) => now >= s && now < s + d);
    if (nwi !== wi) { if (wi >= 0) reset(); wi = nwi; if (wi >= 0) { try { await new Function('A', 'G', 'E', 'F', 'W', 'R', 'K', 'D', 'return (async()=>{' + evs[wi][3] + '})()')(Au, G, E, F, W, R, K, D); } catch (err) { errors.push({ key: evs[wi][0], error: err.message }); console.error('event', evs[wi][0], err.message); } } }
    if (walk) { walk.a.pos.x += walk.v * dt; walk.a.x = walk.a.pos.x; walk.acc += walk.v * dt; const sd = walk.kind === 'wolf' ? 0.25 : walk.v > 3.2 ? 1.16 : 0.42; if (walk.acc >= sd) { walk.acc -= sd; K(walk.kind === 'wolf' ? 'pad' : 'step', { actor: walk.a, x: walk.a.pos.x, z: walk.a.pos.z, model: walk.kind === 'wolf' ? 'wolf' : 'raider', clip: walk.v > 3.2 ? 'run' : 'walk' }); } }
    if (decoding.length) await Promise.allSettled(decoding.splice(0));
    G.time.now = now; G.time.frame++; Au.update(dt); events.emit('frame:presented');
    if (comp) { grMin = Math.min(grMin, comp.reduction); if (wi >= 0) grW[wi] = Math.min(grW[wi], comp.reduction); }
    k++;
    if ((k + 1) * dt < total - 0.05) ctx.suspend((k + 1) * dt).then(step).catch(rejectClock);
    return resume();
  };
  ctx.suspend(dt).then(step).catch(rejectClock);
  const buf = await Promise.race([ctx.startRendering(), clockFailure]);
  const out = []; for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c), q = new Int16Array(d.length); for (let i = 0; i < d.length; i++) q[i] = Math.max(-32768, Math.min(32767, Math.round(d[i] * 32767))); let s = ''; const u = new Uint8Array(q.buffer); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); out.push(btoa(s)); }
  return { pcm: out, windows, grMin, grW, stats: Au.stats || null, voices, errors, sr: SR };
};
async function renderEvents(browser, which, evs, gap = 2.5, fromGame = null) {
  const isOld = which === 'old';
  const assetRoot = fromGame && path.resolve(fromGame, '../app/public/assets');
  const tree = fromGame ? { src: path.join(fromGame, 'src'), man: JSON.parse(fs.readFileSync(path.join(assetRoot, 'manifest.json'))) } : isOld ? oldTree() : null;
  const man = tree ? tree.man : MAN, js = bundle(tree ? tree.src : path.join(GAME, 'src'));
  const files = {}; for (const [id, m] of Object.entries(man.audio)) files[id] = fs.readFileSync(assetRoot ? path.join(assetRoot, m.url) : isOld ? path.join(tree.audioDir, id + '.mp3') : path.join(PUB, 'assets', m.url)).toString('base64');
  const page = await browser.newPage(), pageFailures = [];
  page.on('pageerror', err => pageFailures.push(err.message));
  page.on('console', m => { if (m.type() === 'error' || (m.type() === 'warning' && /\[audio\]/.test(m.text()))) { pageFailures.push(m.text().slice(0, 300)); log('  [page]', m.text().slice(0, 200)); } });
  await page.setContent('<html><body></body></html>'); await page.addScriptTag({ content: js });
  const res = [], parts = [[]]; let dur = 0;     // renders of ≤ 75 s each (keeps the transfer small)
  for (const e of evs) { const d = e[4] || gap; if (dur + d > 75 && parts[parts.length - 1].length) { parts.push([]); dur = 0; } parts[parts.length - 1].push(e); dur += d; }
  for (const part of parts) {
    const r = await page.evaluate(PAGE, { man, files, evs: part, gap, old: isOld && !man.sounds });
    r.errors.push(...pageFailures.splice(0).map(error => ({ key: part[0][0], error })));
    const ch = r.pcm.map(b => { const u = Buffer.from(b, 'base64'); const q = new Int16Array(u.buffer, u.byteOffset, u.byteLength / 2), f = new Float32Array(q.length); for (let j = 0; j < q.length; j++) f[j] = q[j] / 32767; return f; });
    part.forEach((e, j) => { const [s, d] = r.windows[j], a = Math.round(s * r.sr), b = Math.round((s + d) * r.sr); res.push({ key: e[0], label: e[1], cat: e[2], pcm: { sr: r.sr, ch: 2, data: ch.map(c => c.slice(a, b)) }, grMin: r.grW[j], voices: r.voices.filter(v => v.when >= s && v.when < s + d), errors: r.errors.filter(v => v.key === e[0]) }); });
  }
  await page.close();
  return res;
}
/** BS.1770 loudness of the stereo output (both versions measured the same way) */
function measureEvent(r) {
  const l = L.loudness(r.pcm), e = L.envelope(r.pcm, 50, 50), mx = Math.max(...e);
  const n = r.pcm.data[0].length, a = Math.round(2 * r.pcm.sr), st = n > a * 2 ? L.loudness({ sr: r.pcm.sr, ch: 2, data: r.pcm.data.map(c => c.subarray(a)) }).I : l.I;
  return { key: r.key, mmax: l.mmax, I: l.I, Isteady: st, peak: l.peak, sound: mx > -70, rms: +mx.toFixed(1), gr: +(r.grMin || 0).toFixed(2), ids: [...new Set((r.voices || []).map(v => v.id).filter(Boolean))], cues: [...new Set((r.voices || []).map(v => v.cue).filter(Boolean))], errors: r.errors || [] };
}
function evaluateEvents(res) {
  const rows = res.map(measureEvent), bad = [];
  for (const r of rows) for (const e of r.errors) bad.push(r.key + ': ' + e.error);
  for (const r of rows) if (!r.sound && r.key[0] !== '_') bad.push(r.key + ' silent');
  for (const r of rows) if (r.sound && (r.key === '_same_trail' || r.key === '_subtitle')) bad.push(r.key + ' repeated cue');
  for (const r of rows) if (r.key === '_enemy_flee' && r.sound) bad.push('footstep before fleeing raider makes contact');
  for (const r of rows) if ((r.key === '_telegraph' || r.key === '_feint') && r.sound) bad.push(r.key + ' artificial cue should be silent');
  const staff = rows.find(r => r.key === 'wolf_staff_hit'), kick = rows.find(r => r.key === 'wolf_kick_repelled'), torch = rows.find(r => r.key === 'wolf_repelled');
  if (staff && !staff.cues.includes('staff.hit')) bad.push('staff repel missing staff.hit');
  if (staff && !staff.ids.some(id => /^sfx_staff_hit(?:_|$)/.test(id))) bad.push('staff repel missing recorded wooden staff impact');
  if (staff && staff.ids.some(id => /^sfx_block(?:_|$)/.test(id))) bad.push('staff repel reuses metallic sword block');
  if (kick && kick.cues.includes('staff.hit')) bad.push('kick incorrectly plays staff.hit');
  if (torch && torch.cues.includes('staff.hit')) bad.push('torch incorrectly plays staff.hit');
  for (const r of rows.filter(r => r.key === 'staff_swing' || r.key === 'wolf_staff_hit')) if (r.ids.some(id => /^sfx_torch/.test(id))) bad.push(r.key + ' uses torch sample');
  const table = {};
  for (const [k, [tg, tol]] of Object.entries(MIXT)) {
    const v = rows.filter((r, i) => res[i].cat === k).map(r => (k === 'amb' || k === 'music' ? r.Isteady : r.mmax));   // beds and music: integrated, after their 2 s fade-in
    if (!v.length) continue;
    const lo = Math.min(...v), hi = Math.max(...v), ok = lo >= tg - tol && hi <= tg + tol;
    table[k] = { target: tg, tol, min: +lo.toFixed(1), max: +hi.toFixed(1), n: v.length, pass: ok };
    if (!ok) bad.push(`mix ${k}: ${lo.toFixed(1)}…${hi.toFixed(1)} (target ${tg} ±${tol})`);
  }
  return { rows, summary: { pass: bad.length === 0, n: rows.length, silent: rows.filter(r => !r.sound && r.key[0] !== '_').map(r => r.key), mix: table, bad } };
}
async function checkEvents(browser) {
  const res = await renderEvents(browser, 'new', EVENTS), { rows, summary } = evaluateEvents(res);
  items.events = summary;
  fs.mkdirSync(path.join(GAME, '.cache/sound-review'), { recursive: true });
  fs.writeFileSync(path.join(GAME, '.cache/sound-review/events.json'), JSON.stringify(rows, null, 1));
  log(`events: ${rows.length}, silent: ${items.events.silent.length}`); for (const [k, v] of Object.entries(summary.mix)) log(`  mix ${k.padEnd(6)} ${v.min}…${v.max} LUFS (target ${v.target} ±${v.tol}) ${v.pass ? 'ok' : 'FAIL'}`);
  return res;
}

// Keep real buffers, contact dispatch and the whole graph. Isolating the gravel cue makes
// a mistakenly selected sand cue observable as silence, independent of the recording's level.
/** Also runnable on its own with --routing. */
async function checkRouting(browser) {
  const fireScene = fires => `A.setVolumes({sfx:1});G.camera.matrixWorld={elements:[1,0,0]};G.world.props.fires=${JSON.stringify(fires)};A.ambience({fire:null})`;
  const flame = (x, lit = true) => ({ position: { x, z: 0 }, lit });
  const cases = [
    ['cut-right', '', null, "G.camera.matrixWorld={elements:[1,0,0]}; A.sfx('sfx_impact_sand',{at:{x:4,z:0}})"],
    ['companion-gravel', '', null, "G.world.terrain={surfaceAt:()=>'gravel'}; G.assets.manifest.sounds={'step.gravel':G.assets.manifest.sounds['step.gravel']}; W('npc',4,1.4)"],
    ['dodge-gravel', '', null, "G.assets.manifest.sounds={'step.gravel':G.assets.manifest.sounds['step.gravel']};E('player:step',{surface:'gravel',plant:true,clip:'dodge',foot:'L'})"],
    ['effects-muted', '', null, "A.setVolumes({sfx:0}); A.sfx('sfx_impact_sand',{delay:.8})"],
    ['fire-right', '', null, fireScene([flame(4)])],
    ['fire-left', '', null, fireScene([flame(-4)])],
    ['fire-centre', '', null, fireScene([flame(4), flame(-4)])],
    ['fire-out', '', null, fireScene([flame(4, false), flame(21)]), 4],
  ];
  const [cut, companion, dodge, muted, fireRight, fireLeft, fireCentre, fireOut] = await renderEvents(browser, 'new', cases);
  const energy = channel => channel.reduce((sum, sample) => sum + sample * sample, 0);
  const [left, right] = cut.pcm.data.map(energy);
  const usableRight = right > 0 && right > 4 * left;
  const gravel = measureEvent(companion).sound;
  const dodgeGravel = measureEvent(dodge).sound;
  const silent = muted.pcm.data.every(channel => channel.subarray(Math.floor(.7 * muted.pcm.sr)).every(sample => Math.abs(sample) <= 1 / 32767));
  const settledPower = take => take.pcm.data.map(channel => energy(channel.subarray(take.pcm.sr)));
  const [rl, rr] = settledPower(fireRight), [ll, lr] = settledPower(fireLeft), [cl, cr] = settledPower(fireCentre);
  const firePosition = rr > 4 * rl && ll > 4 * lr && cl > 0 && Math.abs(10 * Math.log10(cl / cr)) < 0.1;
  const fireQuiet = fireOut.pcm.data.every(channel => channel.subarray(3 * fireOut.pcm.sr).every(sample => Math.abs(sample) <= 1 / 32767));
  items.routing = { pass: usableRight && gravel && dodgeGravel && silent && firePosition && fireQuiet, cutPansRight: usableRight, companionGravel: gravel, dodgeGravel, mutedTail: silent, firePosition, fireQuiet };
  log('routing:', JSON.stringify(items.routing));
}

// Exercising the first touch requires the browser's real autoplay policy, separate from the offline mix tests.
async function checkGesture() {
  const { chromium } = playwright();
  const { createServer } = await import(path.join(GAME, 'tools/serve.mjs'));
  const browser = await chromium.launch(launchOptions(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=document-user-activation-required']));
  const server = createServer();
  const entries = {};
  let title;
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    for (const entry of ['index', 'world']) {
      const page = await browser.newPage({ isMobile: true, hasTouch: true, viewport: { width: 844, height: 390 } });
      const session = await page.context().newCDPSession(page);
      await page.route('**/assets/manifest.json*', async route => {
        // An app-generated key event cannot grant playback or consume the one physical gesture.
        await session.send('Runtime.evaluate', { expression: "window.dispatchEvent(new KeyboardEvent('keydown', {code:'KeyX'}))", userGesture: false });
        await page.touchscreen.tap(400, 180);
        await route.continue();
      }, { times: 1 });
      await page.goto(`http://127.0.0.1:${server.address().port}/${entry}.html?test=1&q=low`);
      await page.waitForFunction(() => window.__hs?.G.audio, null, { timeout: 60000 });
      entries[entry] = await page.evaluate(() => window.__hs.G.audio.state);
      await page.close();
    }
    title = await require('./gesture-audio-probe.cjs')(browser, 'http://127.0.0.1:' + server.address().port);
  } finally {
    await browser.close();
    server.close();
  }
  items.gesture = { pass: Object.values(entries).every(state => state === 'running') && title.pass, entries, title };
  log('first touch:', JSON.stringify(items.gesture));
}

// ------------------------------------------------------------------------------------------------ the fight: raid wave 3 in lockstep
async function checkFight(browser, secs = 30) {
  const W = require('./perf/_ws.cjs');
  const { createServer } = await import(path.join(GAME, 'tools/serve.mjs'));
  const server = createServer(); await new Promise(r => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 } });
  await ctx.addInitScript(`(() => { const SR = 44100, N = ${secs + 2}; let C = null; window.__offline = () => C;
    window.AudioContext = function () { C = new OfflineAudioContext(2, SR * N, SR); Object.defineProperty(C, 'state', { get: () => 'running' }); C.__resume = OfflineAudioContext.prototype.resume.bind(C); C.resume = () => Promise.resolve(); C.suspend = function (t) { return t === undefined ? Promise.resolve() : OfflineAudioContext.prototype.suspend.call(C, t); }; return C; }; })();`);
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(String(e && e.message || e).slice(0, 200)));
  await page.goto(`${base}/${W.HARNESS}/harness.html?m=play&q=low`, { waitUntil: 'load' });
  await page.waitForFunction('window.__harness && (window.__harness.ready || window.__harness.error)', null, { timeout: 120000 });
  await page.evaluate(() => { const G = window.__harness.G; G.state.fastText = false; G.state.autoPlay = true; G.state.raidWave = 3; G.state.raidBot = 'fencer';
    const ov = G.loop.systems.findIndex(s => s.sys === G.dev.overlay); if (ov >= 0) G.loop.systems.splice(ov, 1);
    const bot = window.__hs.bot; G.loop.add({ update: dt => { if (G.state.mode === 'play') bot.tick(dt); else G.input.feed({ move: { x: 0, y: 0 }, hold: [], press: G.state.mode === 'dialogue' ? ['skip'] : [] }); } }, 1);
    G.sys.director.startChapter(7, 'r_wadi'); });
  await page.waitForFunction(() => { const G = window.__harness.G; return G.state.mode === 'play' && G.state.beat === 'r_wadi' && G.sys.director.level; }, null, { timeout: 300000, polling: 250 });
  const r = await page.evaluate(async secs => {
    const G = window.__harness.G, dt = 1 / 60; G.loop.stop(); G.loop.render = false;
    G.audio.unlock(); const C = window.__offline();
    let last = -1; for (let k = 0; k < 400; k++) { await new Promise(res => setTimeout(res, 50)); const b = G.audio.pcmBytes; if (b === last && b > 0) break; last = b; }
    const counts = {}; for (const n of ['combat:start', 'combat:hit', 'combat:strike', 'combat:swing', 'combat:parry', 'raider:fire', 'rifle:fire', 'combat:bodyfall', 'combat:telegraph']) G.events.on(n, () => { counts[n] = (counts[n] || 0) + 1; });
    let k = 0, grMin = 0, peakV = 0; const fights = [], over = [];
    await new Promise(done => {
      const step = () => {
        G.loop.tick(dt); if (k > 90) { grMin = Math.min(grMin, G.audio.gr); if (G.audio.gr < -1) over.push(k); } peakV = Math.max(peakV, G.audio.voices); fights.push(G.sys.combat && G.sys.combat.active ? 1 : 0); k++;   // (Chrome's offline compressor starts from a stale −16.6 dB that decays over ≈ 0.5 s: the first 1.5 s are not judged)
        if ((k + 1) * dt < secs) C.suspend((k + 1) * dt).then(step); else done();
        return C.__resume();
      };
      C.suspend(dt).then(step); C.startRendering().then(b => { window.__fightBuf = b; done(); });
    });
    const b = window.__fightBuf || await new Promise(res => { const w = () => (window.__fightBuf ? res(window.__fightBuf) : setTimeout(w, 50)); w(); });
    const d = b.getChannelData(0), e = b.getChannelData(1); let pk = 0; for (let i = 0; i < d.length; i++) pk = Math.max(pk, Math.abs(d[i]), Math.abs(e[i]));
    const q = new Int16Array(d.length); for (let i = 0; i < d.length; i++) q[i] = Math.round(Math.max(-1, Math.min(1, 0.5 * (d[i] + e[i]))) * 32767);
    let s = ''; const u = new Uint8Array(q.buffer); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return { ticks: k, grOverTicks: over.length, grOverAt: over.slice(0, 12), grMin, peakV, stats: G.audio.stats, counts, combatTicks: fights.reduce((a, b) => a + b, 0), peak: pk, beat: G.state.beat, mono: btoa(s) };
  }, secs);
  await ctx.close(); server.close();
  const u = Buffer.from(r.mono, 'base64'), q = new Int16Array(u.buffer, u.byteOffset, u.byteLength / 2), f = new Float32Array(q.length); for (let i = 0; i < q.length; i++) f[i] = q[i] / 32767;
  const l = L.loudness({ sr: 44100, ch: 1, data: [f] });
  delete r.mono;
  // the voice limit itself: 40 sounds in one tick (the real wave peaks well under MAX_VOICES) — the quietest / oldest are stolen,
  // nothing new is dropped
  const page2 = await browser.newPage(); await page2.setContent('<html></html>'); await page2.addScriptTag({ content: bundle(path.join(GAME, 'src')) });
  const files = {}; for (const [id, m] of Object.entries(MAN.audio)) if (!/^music_/.test(id)) files[id] = fs.readFileSync(path.join(PUB, 'assets', m.url)).toString('base64');
  const st = await page2.evaluate(PAGE, { man: MAN, files, evs: [['stress', '', null, "for (let i = 0; i < 40; i++) { E('combat:hit',{on:'r1',kind:'hit',foe:F(2 + i % 9)}); E('player:step',{surface:'sand',run:true}); }", 3]], gap: 3, old: false });
  await page2.close();
  r.stress = st.stats;
  const pass = r.grMin >= -1 && r.stats && r.stats.dropped === 0 && r.combatTicks > 60 && errors.length === 0 && st.stats && st.stats.dropped === 0 && st.stats.stolen > 0;
  items.fight = { pass, grMaxDb: +(-r.grMin).toFixed(2), grOverTicks: r.grOverTicks, grOverAt: r.grOverAt, dropped: r.stats && r.stats.dropped, stolen: r.stats && r.stats.stolen, played: r.stats && r.stats.played, peakVoices: r.peakV, combatTicks: r.combatTicks, counts: r.counts, stress: r.stress, mmax: l.mmax, I: l.I, samplePeakDb: +(20 * Math.log10(r.peak || 1e-9)).toFixed(2), beat: r.beat, errors };
  log(`fight (r_wave3, ${secs} s): limiter GR max ${items.fight.grMaxDb} dB, voices peak ${r.peakV}, played ${items.fight.played}, stolen ${items.fight.stolen}, dropped ${items.fight.dropped}, Mmax ${l.mmax}; stress 80 sounds in one tick: ${JSON.stringify(r.stress)}`);
  try {                                                         // the whole fight, for listening (mp3 keeps the set ≤ 12 MB)
    const dir = path.join(GAME, '.cache/sound-review'), wav = path.join(dir, 'fight_r_wave3.wav'); fs.mkdirSync(dir, { recursive: true });
    L.writeWav(wav, [f], 44100); execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-b:a', '96k', path.join(dir, 'fight_r_wave3.mp3')]); fs.unlinkSync(wav);
  } catch { /* ignore */ }
}

// ------------------------------------------------------------------------------------------------ listening set
async function review(browser, newRes) {
  const out = path.join(GAME, '.cache/sound-review'); fs.mkdirSync(out, { recursive: true });
  for (const f of fs.readdirSync(out)) if (/^\d{3}_.*\.mp3$/.test(f)) fs.unlinkSync(path.join(out, f));   // the event pairs (the fight render stays)
  const oldRes = await renderEvents(browser, 'old', EVENTS), nr = newRes || await renderEvents(browser, 'new', EVENTS);
  const index = [];
  const enc = (pcm, name) => { const wav = path.join(out, '_tmp.wav'); const mx = Math.min(pcm.data[0].length, Math.round(pcm.sr * 6)); L.writeWav(wav, pcm.data.map(c => c.slice(0, mx)), pcm.sr);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-b:a', '80k', path.join(out, name)]); fs.unlinkSync(wav); };
  EVENTS.forEach((e, i) => {
    if (e[0][0] === '_') return;
    const o = measureEvent(oldRes[i]), n = measureEvent(nr[i]);
    const of = `${String(i + 1).padStart(3, '0')}_${e[0]}_OLD.mp3`, nf = `${String(i + 1).padStart(3, '0')}_${e[0]}_NEW.mp3`;
    enc(oldRes[i].pcm, of); enc(nr[i].pcm, nf);
    index.push({ event: e[0], label_ar: e[1], old: of, new: nf, oldMmax: o.sound ? o.mmax : null, newMmax: n.mmax, oldSilent: !o.sound });
  });
  fs.writeFileSync(path.join(out, 'events_old.json'), JSON.stringify(oldRes.map(measureEvent), null, 1));
  const fight = fs.existsSync(path.join(out, 'fight_r_wave3.mp3')) ? { file: 'fight_r_wave3.mp3', label_ar: 'قتال الموجة الثالثة في الفزعة (اللعبة الحقيقية، ٣٠ ثانية، NEW فقط)' } : null;
  fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify({ base: BASE, note: 'كل حدث: OLD = خط الأساس المحدد، NEW = ملفات العمل؛ خرج رسم الصوت لكل نسخة (OfflineAudioContext، موسيقى بمسار العيّنات). هذه قياسات إشارة وليست حكماً سمعياً على جودة الخامة.', events: index, fight }, null, 1));
  const mb = fs.readdirSync(out).filter(f => f.endsWith('.mp3')).reduce((a, f) => a + fs.statSync(path.join(out, f)).size, 0) / 1048576;
  items.review = { pass: mb <= 12, files: index.length * 2, MB: +mb.toFixed(2), dir: path.relative(GAME, out) };
  log(`review: ${index.length} events × OLD/NEW, ${mb.toFixed(2)} MB in ${out}`);
}

module.exports = { EVENTS, PAGE, BASE, GAME, MAN, bundle, oldTree, renderEvents, measureEvent, evaluateEvents, checkEvents, checkRouting, launchOptions, playwright };
if (require.main === module) (async () => {
  if (flag('probe')) {                           // debugging: node tools/check_audio.cjs --probe key1,key2 [--old]
    const { chromium } = playwright(), br = await chromium.launch(launchOptions()), keys = A[A.indexOf('--probe') + 1].split(',');
    const res = await renderEvents(br, flag('old') ? 'old' : 'new', EVENTS.filter(e => keys.includes(e[0])));
    for (const r of res) log(JSON.stringify({ ...measureEvent(r), grMin: +r.grMin.toFixed(2) }));
    await br.close(); return;
  }
  if (all || flag('files')) checkFiles();
  if (all || flag('static')) checkStatic();
  if (all || flag('gesture')) await checkGesture();
  let browser = null, ev = null;
  const needB = all || flag('events') || flag('routing') || flag('fight') || flag('review');
  if (needB) { const { chromium } = playwright(); browser = await chromium.launch(launchOptions(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'])); }
  try {
    if (all || flag('events') || flag('review')) ev = await checkEvents(browser);
    if (all || flag('events') || flag('routing')) await checkRouting(browser);
    if (all || flag('fight')) await checkFight(browser, +(A[A.indexOf('--secs') + 1] || 30) || 30);
    if (flag('review')) await review(browser, ev);
  } finally { if (browser) await browser.close(); }
  const pass = Object.values(items).every(i => i.pass);
  console.log(JSON.stringify({ gate: 'audio', pass, items }));
  process.exit(pass ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
