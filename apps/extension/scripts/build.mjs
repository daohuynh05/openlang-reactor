import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
const isWatch = process.argv.includes('--watch');

fs.mkdirSync(path.join(dist, 'icons'), { recursive: true });

// Generate crisp solid-purple + white-L-badge PNG icons at exact 16, 48, 128px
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

function generatePng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.44;
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      const dx = x - cx;
      const dy = y - cy;
      const inCircle = dx * dx + dy * dy <= r * r;
      // Draw stylized "OL" / play bar inside purple circle
      const nx = x / size;
      const ny = y / size;
      const isGlyph =
        (nx >= 0.32 && nx <= 0.44 && ny >= 0.28 && ny <= 0.72) ||
        (nx >= 0.32 && nx <= 0.68 && ny >= 0.60 && ny <= 0.72);
      if (inCircle) {
        if (isGlyph) {
          raw[idx] = 255; raw[idx + 1] = 255; raw[idx + 2] = 255; raw[idx + 3] = 255;
        } else {
          // Indigo-purple gradient
          raw[idx] = 124; raw[idx + 1] = 58; raw[idx + 2] = 237; raw[idx + 3] = 255;
        }
      } else {
        raw[idx] = 0; raw[idx + 1] = 0; raw[idx + 2] = 0; raw[idx + 3] = 0;
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const size of [16, 48, 128]) {
  fs.writeFileSync(path.join(dist, 'icons', `icon-${size}.png`), generatePng(size));
}

fs.copyFileSync(path.join(root, 'manifest.json'), path.join(dist, 'manifest.json'));
fs.copyFileSync(path.join(root, 'popup.html'), path.join(dist, 'popup.html'));

const common = {
  bundle: true,
  sourcemap: false,
  minify: true,
  target: 'chrome120',
  define: {
    'process.env.NODE_ENV': '"production"',
  },
};

const targets = [
  {
    ...common,
    entryPoints: [path.join(root, 'src', 'page-bridge.ts')],
    outfile: path.join(dist, 'page-bridge.js'),
    format: 'iife',
  },
  {
    ...common,
    entryPoints: [path.join(root, 'src', 'content', 'index.tsx')],
    outfile: path.join(dist, 'content.js'),
    format: 'iife',
  },
  {
    ...common,
    entryPoints: [path.join(root, 'src', 'background.ts')],
    outfile: path.join(dist, 'background.js'),
    format: 'esm',
  },
  {
    ...common,
    entryPoints: [path.join(root, 'src', 'popup', 'index.tsx')],
    outfile: path.join(dist, 'popup.js'),
    format: 'esm',
  },
  {
    ...common,
    entryPoints: [path.join(root, 'src', 'webapp-bridge.ts')],
    outfile: path.join(dist, 'webapp-bridge.js'),
    format: 'iife',
  },
];

if (isWatch) {
  const contexts = await Promise.all(targets.map((t) => esbuild.context(t)));
  await Promise.all(contexts.map((c) => c.watch()));
  console.log('[OpenLang Extension] Watching for changes...');
} else {
  await Promise.all(targets.map((t) => esbuild.build(t)));
  console.log('[OpenLang Extension] Build complete -> apps/extension/dist');
}
