import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const required = ['index.html', 'world.html', 'game.js', 'world.js', 'game.css', 'world.css',
  'app-release.json', 'assets/manifest.json', 'THIRD_PARTY_NOTICES.txt'];

function localFile(root, value, relativeTo = '') {
  if (typeof value !== 'string' || !value || /^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//')) {
    throw new Error(`Expected a bundled local asset, received ${JSON.stringify(value)}`);
  }
  const clean = decodeURIComponent(value.split(/[?#]/, 1)[0]);
  const target = path.resolve(root, clean.startsWith('/') ? clean.slice(1) : path.join(relativeTo, clean));
  if (target !== root && !target.startsWith(root + path.sep)) throw new Error(`Asset escapes bundle: ${value}`);
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) throw new Error(`Missing bundled asset: ${path.relative(root, target)}`);
  return target;
}

export function inspectBundle(directory) {
  const root = path.resolve(directory);
  required.forEach(file => localFile(root, file));
  const release = JSON.parse(fs.readFileSync(path.join(root, 'app-release.json'), 'utf8'));
  if (typeof release.build !== 'string' || !release.build || !Array.isArray(release.releases) || !release.releases.length) {
    throw new Error('Build game first: app-release.json must identify the packaged release.');
  }
  const expected = process.env.GIT_COMMIT_SHA;
  if (expected && !release.build.endsWith(`-${expected}`)) throw new Error('Web bundle does not match GIT_COMMIT_SHA. Rebuild game before packaging.');
  for (const file of ['index.html', 'world.html']) {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    if (!html.includes(release.build)) throw new Error(`${file} does not match release ${release.build}`);
    for (const match of html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)=["']([^"']+)["']/gi)) localFile(root, match[1]);
  }
  let manifestAssets = 0;
  const visitManifest = value => {
    if (!value || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value)) {
      if (key === 'url' && typeof item === 'string') { localFile(root, item, 'assets'); manifestAssets++; }
      else visitManifest(item);
    }
  };
  visitManifest(JSON.parse(fs.readFileSync(path.join(root, 'assets/manifest.json'), 'utf8')));
  const files = [];
  function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const absolute = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`A bundle must not depend on symlinks: ${absolute}`);
      if (entry.isDirectory()) { walk(absolute); continue; }
      if (!entry.isFile()) throw new Error(`Unsupported bundle entry: ${absolute}`);
      const content = fs.readFileSync(absolute), relative = path.relative(root, absolute).split(path.sep).join('/');
      if (relative.endsWith('.js')) {
        const js = content.toString('utf8');
        for (const match of js.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*)["'](\.{1,2}\/[^"']+)["']/g)) {
          localFile(root, match[1], path.dirname(relative));
        }
      }
      files.push({ path: relative, bytes: content.length, sha256: createHash('sha256').update(content).digest('hex') });
    }
  }
  walk(root);
  return { build: release.build, manifestAssets, fileCount: files.length, bytes: files.reduce((n, f) => n + f.bytes, 0), files };
}

export function inspectConfiguration(config) {
  if (config.appId !== 'com.salmmmmz.haybatalsahra') throw new Error('Changing the app identifier requires an explicit save/distribution migration.');
  if (config.webDir !== 'www' || config.server?.url) throw new Error('The iOS app must load its bundled www files, not a remote URL.');
  if (config.server?.hostname !== 'localhost' || config.server?.iosScheme !== 'capacitor') {
    throw new Error('Keep capacitor://localhost stable so future updates retain the same storage origin.');
  }
  if (config.server?.allowNavigation?.length || config.server?.cleartext) throw new Error('Unexpected remote navigation or cleartext configuration.');
}
