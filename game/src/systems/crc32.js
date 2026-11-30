/**
 * CRC-32 (IEEE 802.3, the zip / PNG polynomial) — shared by the world save's copies (worldsave.js) and the export-code encoder
 * (codec.js, GDD-P0 item 18). Pure; the table is made once at module load.
 *   crc32(bytes: Uint8Array) → unsigned 32-bit int · crc32Text(string) → the same over its UTF-8 bytes
 */
const TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; TABLE[n] = c >>> 0; }

export function crc32(bytes, from = 0, to = bytes.length) {
  let c = 0xffffffff;
  for (let i = from; i < to; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export const crc32Text = s => crc32(new TextEncoder().encode(s));
/** 8 lowercase hex digits */
export const hex8 = n => (n >>> 0).toString(16).padStart(8, '0');
