// p4_base OSS-01 / T49: every shipped third-party file has a notice with an allowed licence, a copyright line and the licence text.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { checkNotices, shippedFiles, npmKey, fontCopyright } from '../../tools/notices.mjs';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NM = path.join(GAME, 'node_modules');
const NOTICES = fs.readFileSync(path.join(GAME, '../app/public/THIRD_PARTY_NOTICES.txt'), 'utf8');
const FONTS = [...fs.readFileSync(path.join(GAME, 'tools/build.mjs'), 'utf8').matchAll(/\['(@fontsource\/[^']+)'/g)].map(m => m[1]);

async function shipped() {
  const r = await esbuild.build({ bundle: true, format: 'esm', write: false, metafile: true, splitting: true, outdir: path.join(GAME, '.cache/notices-test'),
    entryPoints: { game: path.join(GAME, 'src/main.js') }, define: { __DEV__: 'false', __BUILD__: '"x"', __SPLIT__: 'true' },
    loader: { '.glsl': 'text', '.css': 'css', '.woff2': 'file' }, external: ['/fonts/*', 'fonts/*'], logLevel: 'error' });
  return shippedFiles(r.metafile, FONTS, { game: GAME });
}

test('T49: the production bundle + fonts ship only noticed third-party files (0 problems)', async () => {
  const files = await shipped();
  assert.ok(files.includes('three/build/three.module.js') && files.includes('three/examples/jsm/libs/meshopt_decoder.module.js'), 'three core + meshopt decoder are shipped');
  assert.equal(FONTS.length, 5, 'five font files copied');
  assert.ok(!files.some(f => f.startsWith('src/')), 'no file of the game\'s own src/ counts as third-party today: ' + files.filter(f => f.startsWith('src/')));
  const r = checkNotices({ files, notices: NOTICES, nodeModules: NM, game: GAME });
  assert.deepEqual(r.problems, []);
});

// review R3: a font's notice must carry the copyright the font file itself declares (name table, nameID 0; OFL-1.1 condition 2)
test('T49 fonts: the shipped woff2 copyright lines are read from the files and each is in its section', () => {
  assert.deepEqual(fontCopyright(fs.readFileSync(path.join(NM, '@fontsource/tajawal/files/tajawal-arabic-400-normal.woff2'))), ['(c) 2017 by Boutros International. All rights reserved.']);
  assert.ok(fontCopyright(fs.readFileSync(path.join(NM, '@fontsource/aref-ruqaa/files/aref-ruqaa-arabic-700-normal.woff2')))[0].startsWith('Copyright 2015-2021 The Aref Ruqaa Project Authors'));
  const ok = checkNotices({ files: FONTS, notices: NOTICES, nodeModules: NM, game: GAME });
  assert.deepEqual(ok.problems, []);
  const bad = checkNotices({ files: FONTS, notices: NOTICES.split('(c) 2017 by Boutros International. All rights reserved.').join('Google Inc.'), nodeModules: NM, game: GAME });
  assert.ok(bad.problems.some(p => p.startsWith('@fontsource/tajawal/files/tajawal-arabic-400-normal.woff2') && p.includes('Boutros')), bad.problems.join('; '));
});

// review R2: a third-party file vendored into the game's own tree (src/vendor/…, or any file with a licence / copyright header) is
// a shipped third-party file too — esbuild's legalComments:'none' strips its header, so the notices file is the only place left
async function shippedFrom(tree) {
  const root = path.join(GAME, '.cache/test-notices'); fs.rmSync(root, { recursive: true, force: true });
  for (const [f, body] of Object.entries(tree)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), body); }
  const r = await esbuild.build({ bundle: true, format: 'esm', write: false, metafile: true, outdir: path.join(root, 'out'), entryPoints: [path.join(root, 'src/main.js')], logLevel: 'error' });
  return shippedFiles(r.metafile, [], { game: GAME }).map(f => f.replace('.cache/test-notices/', ''));
}
test('T49 vendored: src/vendor files and files with a licence header are third-party; unlisted → refused, listed → ok', async () => {
  const MIT = 'Permission is hereby granted, free of charge, to any person obtaining a copy of this software';
  const files = await shippedFrom({
    'src/main.js': "import { tiny } from './vendor/tinylib.js'; import { foo } from './lib/foo.js'; import { own } from './own.js'; console.log(tiny(1), foo(2), own(3));\n",
    'src/vendor/tinylib.js': '/* tinylib v1.0.0 */\nexport const tiny = a => a * 2;\n',
    'src/lib/foo.js': '/*! foo 2.1 | Copyright (c) 2020 Some Author | MIT License */\nexport const foo = a => a + 1;\n',
    'src/own.js': '// the game\'s own code: no licence header\nexport const own = a => a;\n',
  });
  assert.deepEqual(files.sort(), ['src/lib/foo.js', 'src/vendor/tinylib.js']);
  const keys = files.map(f => '.cache/test-notices/' + f);
  const r1 = checkNotices({ files: keys, notices: NOTICES, nodeModules: NM, game: GAME });
  assert.equal(r1.ok, false); assert.ok(keys.every(k => r1.problems.some(p => p.startsWith(k + ': shipped, but listed in no section'))), r1.problems.join('; '));
  const listed = NOTICES + `\nPackage: foo 2.1 + tinylib 1.0.0 (vendored)\nLicense: MIT\nFiles: ${keys[0]}\nFiles: ${keys[1]}\n----\nCopyright (c) 2020 Some Author\n\n${MIT}\n`;
  assert.deepEqual(checkNotices({ files: keys, notices: listed, nodeModules: NM, game: GAME }).problems, []);
  const wrong = listed.replace('License: MIT\nFiles: ' + keys[0], 'License: ISC\nFiles: ' + keys[0]).replace(MIT, MIT + '\nPermission to use, copy, modify');
  assert.ok(checkNotices({ files: keys, notices: wrong, nodeModules: NM, game: GAME }).problems.some(p => p.includes('src/lib/foo.js') && p.includes('MIT')), 'a header licence (MIT) that differs from the section (ISC) is refused');
  fs.rmSync(path.join(GAME, '.cache/test-notices'), { recursive: true, force: true });
});

test('T49 broken cases: an unlisted file, a disallowed licence, a missing copyright or licence text all fail', async () => {
  const files = await shipped();
  const r1 = checkNotices({ files: [...files, 'left-pad/index.js'], notices: NOTICES, nodeModules: NM });
  assert.equal(r1.ok, false); assert.ok(r1.problems.some(p => p.startsWith('left-pad/index.js')), r1.problems.join('; '));
  const r2 = checkNotices({ files, notices: NOTICES.replace('License: MIT', 'License: GPL-3.0'), nodeModules: NM });
  assert.equal(r2.ok, false); assert.ok(r2.problems.some(p => p.includes('GPL-3.0')));
  const r3 = checkNotices({ files, notices: NOTICES.replace('Copyright (C) 2016-2022, by Arseny Kapoulkine (arseny.kapoulkine@gmail.com)', ''), nodeModules: NM });
  assert.equal(r3.ok, false); assert.ok(r3.problems.some(p => p.includes('meshoptimizer') && p.includes('copyright')), r3.problems.join('; '));
  const r4 = checkNotices({ files, notices: NOTICES.split('SIL OPEN FONT LICENSE Version 1.1').join('SIL licence'), nodeModules: NM });
  assert.equal(r4.ok, false); assert.ok(r4.problems.some(p => p.includes('OFL-1.1 licence text')));
  const r5 = checkNotices({ files, notices: NOTICES.replace('Files: three/examples/jsm/utils/SkeletonUtils.js\n', ''), nodeModules: NM });
  assert.equal(r5.ok, false); assert.ok(r5.problems.some(p => p.startsWith('three/examples/jsm/utils/SkeletonUtils.js')));
  const r6 = checkNotices({ files, notices: '', nodeModules: NM });
  assert.equal(r6.ok, false);
});

test('npmKey reads paths through symlinked node_modules', () => {
  assert.equal(npmKey('../../../x/game/node_modules/three/build/three.module.js'), 'three/build/three.module.js');
  assert.equal(npmKey('src/main.js'), null);
});
