import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectBundle, inspectConfiguration } from './bundle.mjs';

const mobile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.resolve(mobile, '../app/public');
const destination = path.join(mobile, 'www');
const staging = path.join(mobile, '.www-staging');
inspectConfiguration(JSON.parse(fs.readFileSync(path.join(mobile, 'capacitor.config.json'), 'utf8')));
// Check before replacing the previous package. The parent build owns app/public.
inspectBundle(source);
fs.rmSync(staging, { recursive: true, force: true });
try {
  fs.cpSync(source, staging, {
    recursive: true,
    filter(file) {
      const relative = path.relative(source, file).split(path.sep).join('/');
      if (fs.lstatSync(file).isSymbolicLink()) throw new Error(`Do not package linked resources: ${relative}`);
      // Browser review recordings and hosting headers do not belong in the installed game.
      return relative !== 'reviews' && relative !== '_headers' && relative !== 'robots.txt'
        && !relative.split('/').some(name => name.startsWith('.')) && !relative.endsWith('.map');
    },
  });
  fs.copyFileSync(path.join(mobile, 'NATIVE_THIRD_PARTY_NOTICES.txt'), path.join(staging, 'NATIVE_THIRD_PARTY_NOTICES.txt'));
  const report = inspectBundle(staging);
  fs.rmSync(destination, { recursive: true, force: true });
  fs.renameSync(staging, destination);
  fs.mkdirSync(path.join(mobile, 'artifacts'), { recursive: true });
  fs.writeFileSync(path.join(mobile, 'artifacts/pack-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`Bundled ${report.fileCount} files (${(report.bytes / 1048576).toFixed(1)} MiB), ${report.manifestAssets} manifest assets, build ${report.build}.`);
} catch (error) {
  fs.rmSync(staging, { recursive: true, force: true });
  throw error;
}
