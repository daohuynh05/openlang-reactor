import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '..', 'public', 'icons');
fs.mkdirSync(outDir, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

// Opaque gradient purple->indigo icon with crisp white "OL" monogram (iOS requires opaque PNG for apple-touch-icon)
function generateAppIcon(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      const nx = x / size;

      // Subtle purple-to-indigo diagonal gradient background
      const t = (nx + ny) * 0.5;
      let r = Math.round(124 * (1 - t) + 79 * t);
      let g = Math.round(58 * (1 - t) + 70 * t);
      let b = Math.round(237 * (1 - t) + 229 * t);

      // Draw "O" on left half (centered at 0.34, 0.50)
      const ox = (nx - 0.34) / 0.14;
      const oy = (ny - 0.5) / 0.21;
      const oDist = ox * ox + oy * oy;
      const isO = oDist <= 1.0 && oDist >= 0.34;

      // Draw "L" on right half
      const isL =
        (nx >= 0.56 && nx <= 0.65 && ny >= 0.29 && ny <= 0.71) ||
        (nx >= 0.56 && nx <= 0.79 && ny >= 0.62 && ny <= 0.71);

      if (isO || isL) {
        r = 255; g = 255; b = 255;
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

fs.writeFileSync(path.join(outDir, 'apple-touch-icon.png'), generateAppIcon(180));
fs.writeFileSync(path.join(outDir, 'icon-192.png'), generateAppIcon(192));
fs.writeFileSync(path.join(outDir, 'icon-512.png'), generateAppIcon(512));
console.log('[OpenLang Web] Generated iOS/PWA icons (180, 192, 512px)');
