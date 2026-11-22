/**
 * OSS-01 (p4_base): licence-notice check, per shipped file. app/public/THIRD_PARTY_NOTICES.txt has one section per third-party
 * component:  "Package: …" / "License: <SPDX id>" / "Files: <path after node_modules/, or under game/ for a vendored file>" lines,
 * then the copyright line(s) and the full licence text. Every third-party file the production build ships must be listed in a
 * section whose licence is allowed, which carries a copyright line and the licence text, and whose licence matches the file's own
 * declaration (package.json, or the file's header when it carries its own licence). Third-party = esbuild metafile inputs under
 * node_modules + the fonts build.mjs copies + (review R2) any input of the game's own tree that is vendored: under a vendor/
 * directory, or with a licence / copyright header (legalComments:'none' strips that header from the bundle, so this file is the
 * only notice left). Fonts (review R3): the copyright the font file itself declares (name table, nameID 0 — OFL-1.1 condition 2)
 * must appear in its section.
 *   tools/build.mjs calls checkNotices() after the game bundle (production: failure → exit 1; dev: warning).
 *   node tools/notices.mjs            → builds a throw-away metafile of src/main.js and checks it (exit 1 on a problem)
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

export const ALLOWED = ['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', 'Zlib', 'OFL-1.1', 'CC0-1.0'];
/** a phrase of each licence's text that must be present in its section */
const TEXT = { MIT: 'Permission is hereby granted', 'Apache-2.0': 'Apache License', 'BSD-2-Clause': 'Redistribution and use',
  'BSD-3-Clause': 'Redistribution and use', ISC: 'Permission to use, copy, modify', Zlib: "provided 'as-is'", 'OFL-1.1': 'SIL OPEN FONT LICENSE Version 1.1',
  'CC0-1.0': 'CC0' };

/** the path after the last node_modules/ (esbuild reports inputs through symlinks, e.g. ../../x/game/node_modules/three/…) */
export const npmKey = p => { const s = p.replace(/\\/g, '/'), i = s.lastIndexOf('node_modules/'); return i < 0 ? null : s.slice(i + 13); };
const pkgOf = key => (key.startsWith('@') ? key.split('/').slice(0, 2) : key.split('/').slice(0, 1)).join('/');
/** a header that says "third-party": a licence tag, an SPDX id, a /*! banner or a dated copyright line */
const LEGAL = /@license|@preserve|SPDX-License-Identifier|^\s*\/\*!|Copyright\s*(?:\(c\)|©)?\s*\d{4}|(?:\(c\)|©)\s*\d{4}/im;
/** licences a header can declare (allowed ones + the usual copyleft ones, so a mismatch is seen) */
const DECLARABLE = [...ALLOWED, 'GPL', 'LGPL', 'AGPL', 'MPL', 'EPL', 'CC-BY'];
const declaredIn = head => DECLARABLE.filter(id => new RegExp(`(^|[^\\w-])${id.replace(/[.-]/g, '\\$&')}(?![\\w-])`).test(head) ||
  (id === 'MIT' && /MIT License|Permission is hereby granted/.test(head)) || (id === 'Apache-2.0' && /Apache License/.test(head)));
const norm = t => t.replace(/\s+/g, ' ').trim();

/**
 * The copyright notice(s) a font file declares: name table, nameID 0 (sfnt .ttf/.otf, WOFF 1, WOFF2). Returns [] when it has none.
 * @param {Uint8Array} bytes
 */
export function fontCopyright(bytes) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), sig = b.toString('latin1', 0, 4);
  let name = null;
  if (sig === 'wOF2') {                                     // WOFF2: table directory, then one brotli stream of all tables in order
    const n = b.readUInt16BE(12), comp = b.readUInt32BE(20); let off = 48;
    const u128 = () => { let v = 0; for (let i = 0; i < 5; i++) { const c = b[off++]; v = v * 128 + (c & 0x7f); if (!(c & 0x80)) return v; } return v; };
    const KNOWN = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp',
      'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ',
      'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop',
      'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill'];
    const dir = [];
    for (let i = 0; i < n; i++) {
      const f = b[off++]; let tag = KNOWN[f & 0x3f]; if ((f & 0x3f) === 63) { tag = b.toString('latin1', off, off + 4); off += 4; }
      const tv = (f >> 6) & 3, orig = u128(); let len = orig;
      if ((tag === 'glyf' || tag === 'loca') ? tv === 0 : tv !== 0) len = u128();
      dir.push({ tag, len });
    }
    if (b.readUInt32BE(4) === 0x74746366) return [];        // a font collection: not shipped here
    const data = zlib.brotliDecompressSync(b.subarray(off, off + comp)); let p = 0;
    for (const t of dir) { if (t.tag === 'name') name = data.subarray(p, p + t.len); p += t.len; }
  } else if (sig === 'wOFF') {                              // WOFF 1: per-table zlib
    const n = b.readUInt16BE(12);
    for (let i = 0; i < n; i++) {
      const r = 44 + i * 20; if (b.toString('latin1', r, r + 4) !== 'name') continue;
      const o = b.readUInt32BE(r + 4), cl = b.readUInt32BE(r + 8), ol = b.readUInt32BE(r + 12), raw = b.subarray(o, o + cl);
      name = cl < ol ? zlib.inflateSync(raw) : raw;
    }
  } else if (b.readUInt32BE(0) === 0x00010000 || sig === 'OTTO' || sig === 'true') {
    const n = b.readUInt16BE(4);
    for (let i = 0; i < n; i++) { const r = 12 + i * 16; if (b.toString('latin1', r, r + 4) === 'name') name = b.subarray(b.readUInt32BE(r + 8), b.readUInt32BE(r + 8) + b.readUInt32BE(r + 12)); }
  } else throw new Error('not a font file (sfnt / WOFF / WOFF2)');
  if (!name) return [];
  const count = name.readUInt16BE(2), so = name.readUInt16BE(4), out = new Set();
  for (let i = 0; i < count; i++) {
    const r = 6 + i * 12, pid = name.readUInt16BE(r), nid = name.readUInt16BE(r + 6), len = name.readUInt16BE(r + 8), o = name.readUInt16BE(r + 10);
    if (nid !== 0) continue;
    const raw = name.subarray(so + o, so + o + len); let t = '';
    if (pid === 0 || pid === 3) for (let k = 0; k + 1 < raw.length; k += 2) t += String.fromCharCode(raw.readUInt16BE(k)); else t = raw.toString('latin1');
    if (norm(t)) out.add(norm(t));
  }
  return [...out];
}

/** sections of the notices file: [{ pkg, license, files:Set, body }] */
export function parseNotices(text) {
  const out = []; let cur = null;
  for (const line of text.split('\n')) {
    const m = /^(Package|License|Files):\s*(.*)$/.exec(line.trim());
    if (m && m[1] === 'Package') { cur = { pkg: m[2], license: null, files: new Set(), body: '' }; out.push(cur); continue; }
    if (!cur) continue;
    if (m && m[1] === 'License') cur.license = m[2].trim();
    else if (m && m[1] === 'Files') cur.files.add(m[2].trim().split(/\s+/)[0]);
    else cur.body += line + '\n';
  }
  return out;
}

/**
 * @param {{ files: string[], notices: string, nodeModules?: string, game?: string }} o  files = shipped third-party keys (path after
 *   node_modules/, or the path under game/ of a vendored file); nodeModules / game: where to read package.json, headers and fonts
 * @returns {{ ok: boolean, problems: string[], files: string[] }}
 */
export function checkNotices({ files, notices, nodeModules, game }) {
  const secs = parseNotices(notices || ''); const problems = [];
  if (!secs.length) problems.push('THIRD_PARTY_NOTICES.txt missing or has no "Package:" section');
  for (const s of secs) {
    if (!ALLOWED.includes(s.license)) problems.push(`${s.pkg}: licence "${s.license}" is not in the allow-list (${ALLOWED.join(', ')})`);
    if (!/^\s*Copyright(?:\s*©|\s*\(C\)|:)?\s+(?!notice|Holder)\S{2,}/m.test(s.body)) problems.push(`${s.pkg}: no copyright line`);
    if (TEXT[s.license] && !s.body.includes(TEXT[s.license])) problems.push(`${s.pkg}: the ${s.license} licence text is missing`);
  }
  for (const f of [...new Set(files)].sort()) {
    const s = secs.find(x => x.files.has(f));
    if (!s) { problems.push(`${f}: shipped, but listed in no section of THIRD_PARTY_NOTICES.txt`); continue; }
    const local = !f.includes('/node_modules/') && game && fs.existsSync(path.join(game, f)) && !(nodeModules && fs.existsSync(path.join(nodeModules, f)));
    if (local) {                                             // vendored into the game's tree: its header's licence must match the section
      let head = ''; try { head = fs.readFileSync(path.join(game, f), 'utf8').slice(0, 2000); } catch { /* unreadable */ }
      const d = declaredIn(head);
      if (d.length && !d.includes(s.license)) problems.push(`${f}: listed as ${s.license}, but its header declares ${d.join(' / ')}`);
      continue;
    }
    if (!nodeModules) continue;
    if (/\.(woff2?|ttf|otf)$/i.test(f)) {                     // review R3: the font's own copyright notice must be in its section
      let cr = null; try { cr = fontCopyright(fs.readFileSync(path.join(nodeModules, f))); } catch (e) { problems.push(`${f}: cannot read the font's copyright (${e.message})`); }
      for (const c of cr || []) if (!norm(s.body).includes(c)) problems.push(`${f}: the font declares "${c}" (name table, nameID 0), which its section does not carry`);
    }
    const pj = path.join(nodeModules, pkgOf(f), 'package.json'); let declared = null;
    try { declared = JSON.parse(fs.readFileSync(pj, 'utf8')).license || null; } catch { /* no package.json */ }
    if (declared && declared !== s.license) {
      let head = ''; try { head = fs.readFileSync(path.join(nodeModules, f), 'utf8').slice(0, 600); } catch { /* binary or missing */ }
      if (!head.includes(s.license)) problems.push(`${f}: listed as ${s.license}, but its package declares ${declared}`);
    }
  }
  return { ok: problems.length === 0, problems, files: [...new Set(files)].sort() };
}

/**
 * shipped third-party keys of a build: esbuild metafile inputs under node_modules + copied files (node_modules-relative) + (with
 * opts.game) the inputs of the game's own tree that are vendored — under a vendor/ directory or with a licence / copyright header —
 * as paths under game/ (esbuild names inputs relative to opts.cwd, its working directory, default process.cwd())
 */
export function shippedFiles(metafile, copied = [], { game = null, cwd = process.cwd() } = {}) {
  const ins = Object.keys(metafile.inputs || {}), keys = ins.map(npmKey).filter(Boolean), local = [];
  if (game) for (const k of ins) {
    if (npmKey(k) || /^[\w-]+:/.test(k)) continue;              // npm, or a virtual (namespace:) input
    const abs = path.resolve(cwd, k), rel = path.relative(game, abs).split(path.sep).join('/');
    if (rel.startsWith('../')) continue;
    let head = ''; try { head = fs.readFileSync(abs, 'utf8').slice(0, 2000); } catch { continue; }
    if (/(^|\/)vendor\//.test(rel) || LEGAL.test(head)) local.push(rel);
  }
  return [...new Set([...keys, ...copied, ...local])];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const esbuild = await import('esbuild');
  const r = await esbuild.build({ bundle: true, format: 'esm', write: false, metafile: true, splitting: true, outdir: path.join(GAME, '.cache/notices'),
    entryPoints: { game: path.join(GAME, 'src/main.js') }, define: { __DEV__: 'false', __BUILD__: '"x"', __SPLIT__: 'true' },
    loader: { '.glsl': 'text', '.css': 'css', '.woff2': 'file' }, external: ['/fonts/*', 'fonts/*'], logLevel: 'error' });
  const src = fs.readFileSync(path.join(GAME, 'tools/build.mjs'), 'utf8');
  const fonts = [...src.matchAll(/\['(@fontsource\/[^']+)'/g)].map(m => m[1]);
  const res = checkNotices({ files: shippedFiles(r.metafile, fonts, { game: GAME }), notices: fs.readFileSync(path.join(GAME, '../app/public/THIRD_PARTY_NOTICES.txt'), 'utf8'), nodeModules: path.join(GAME, 'node_modules'), game: GAME });
  console.log(JSON.stringify({ ok: res.ok, files: res.files, problems: res.problems }, null, 1));
  process.exit(res.ok ? 0 : 1);
}
