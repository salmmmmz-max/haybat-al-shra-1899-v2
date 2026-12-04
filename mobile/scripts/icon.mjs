import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const mobile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requireGame = createRequire(path.resolve(mobile, '../game/package.json'));
const sharp = requireGame('sharp');
// The unquantized 192px original has more source fidelity than the existing 512px upsample.
// Keep the established icon composition; scaling does not invent high-resolution detail.
await sharp(path.resolve(mobile, '../app/public/favicon.png'))
  .resize(1024, 1024, { fit: 'fill', kernel: 'lanczos3' })
  .flatten({ background: '#0b0806' })
  .removeAlpha()
  .png({ palette: false, compressionLevel: 9 })
  .toFile(path.join(mobile, 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png'));
console.log('Created the opaque 1024px iOS icon from the original game icon.');
