import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
const outPath = join(rootDir, "assets", "icon.png");

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc ^= buffer[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function distToRoundedRect(px, py, cx, cy, halfW, halfH, r) {
  const qx = Math.abs(px - cx) - (halfW - r);
  const qy = Math.abs(py - cy) - (halfH - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function distToFourPointStar(px, py, cx, cy, radius) {
  const dx = Math.abs(px - cx) / radius;
  const dy = Math.abs(py - cy) / radius;
  // Superellipse (p = 0.55) creates a crisp 4-point sparkle star.
  const val = Math.pow(dx, 0.58) + Math.pow(dy, 0.58);
  return (val - 1) * radius * 0.55;
}

const size = 128;
const raw = Buffer.alloc(size * (1 + size * 4));

for (let y = 0; y < size; y++) {
  const rowOffset = y * (1 + size * 4);
  raw[rowOffset] = 0;
  for (let x = 0; x < size; x++) {
    const px = x + 0.5;
    const py = y + 0.5;
    const bgDist = distToRoundedRect(px, py, 64, 64, 58, 58, 26);
    const bgAlpha = Math.max(0, Math.min(1, 0.5 - bgDist));

    // Indigo-to-violet deep badge gradient.
    const t = (x * 0.35 + y * 0.65) / size;
    let r = Math.round(49 + t * 28);
    let g = Math.round(46 + t * 18);
    let b = Math.round(129 + t * 52);
    const a = bgAlpha;

    // Two sleek pill silhouettes below a 4-point sparkle star.
    const starMain = distToFourPointStar(px, py, 50, 44, 21);
    const starSmall = distToFourPointStar(px, py, 82, 34, 10);
    const pill1 = distToRoundedRect(px, py, 52, 80, 26, 9, 9);
    const pill2 = distToRoundedRect(px, py, 74, 100, 22, 8, 8);

    const starAlpha = Math.max(0, Math.min(1, 0.5 - Math.min(starMain, starSmall)));
    const pill1Alpha = Math.max(0, Math.min(1, 0.5 - pill1)) * 0.92;
    const pill2Alpha = Math.max(0, Math.min(1, 0.5 - pill2)) * 0.68;

    if (bgAlpha > 0) {
      if (pill2Alpha > 0) {
        r = Math.round(r * (1 - pill2Alpha) + 199 * pill2Alpha);
        g = Math.round(g * (1 - pill2Alpha) + 210 * pill2Alpha);
        b = Math.round(b * (1 - pill2Alpha) + 254 * pill2Alpha);
      }
      if (pill1Alpha > 0) {
        r = Math.round(r * (1 - pill1Alpha) + 248 * pill1Alpha);
        g = Math.round(g * (1 - pill1Alpha) + 250 * pill1Alpha);
        b = Math.round(b * (1 - pill1Alpha) + 252 * pill1Alpha);
      }
      if (starAlpha > 0) {
        r = Math.round(r * (1 - starAlpha) + 253 * starAlpha);
        g = Math.round(g * (1 - starAlpha) + 224 * starAlpha);
        b = Math.round(b * (1 - starAlpha) + 71 * starAlpha);
      }
    }

    const idx = rowOffset + 1 + x * 4;
    raw[idx] = r;
    raw[idx + 1] = g;
    raw[idx + 2] = b;
    raw[idx + 3] = Math.round(a * 255);
  }
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(size, 0);
ihdr.writeUInt32BE(size, 4);
ihdr[8] = 8;
ihdr[9] = 6;
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  pngChunk("IHDR", ihdr),
  pngChunk("IDAT", deflateSync(raw, { level: 9 })),
  pngChunk("IEND", Buffer.alloc(0)),
]);

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, png);
console.log(`Wrote ${outPath} (${png.length} bytes)`);
