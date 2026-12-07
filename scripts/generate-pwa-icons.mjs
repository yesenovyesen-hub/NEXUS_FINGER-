import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const outDir = path.resolve(__dirname, '../client/public');

// CRC32 table for valid PNG chunks
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOffset = y * (width * 4 + 1);
    raw[rowOffset] = 0; // filter type 0 (None)
    rgba.copy(raw, rowOffset + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const c1 = vx * wx + vy * wy;
  if (c1 <= 0) return Math.hypot(px - ax, py - ay);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(px - bx, py - by);
  const t = c1 / c2;
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function roundedRectSdf(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Geometric NX Swiss Terminal monogram segments in normalized [0..1] space.
 */
function nxMonogramSdf(u, v, scale = 1) {
  // Center scaling around (0.5, 0.5)
  const x = (u - 0.5) / scale + 0.5;
  const y = (v - 0.5) / scale + 0.5;

  const top = 0.27;
  const bot = 0.73;
  // Letter N (left half)
  const nL = 0.19;
  const nR = 0.45;
  // Letter X (right half)
  const xL = 0.55;
  const xR = 0.81;

  const strokeRadius = 0.046;
  const d = Math.min(
    distToSegment(x, y, nL, bot, nL, top),
    distToSegment(x, y, nL, top, nR, bot),
    distToSegment(x, y, nR, bot, nR, top),
    distToSegment(x, y, xL, top, xR, bot),
    distToSegment(x, y, xR, top, xL, bot)
  );
  return (d - strokeRadius) * scale;
}

function renderIcon(size, monochromeBadge) {
  const rgba = Buffer.alloc(size * size * 4);
  const aa = 1.35 / size;

  for (let py = 0; py < size; py++) {
    const v = (py + 0.5) / size;
    for (let px = 0; px < size; px++) {
      const u = (px + 0.5) / size;
      const idx = (py * size + px) * 4;

      if (monochromeBadge) {
        // Pure transparent background + crisp solid white NX silhouette for Android status bar
        const d = nxMonogramSdf(u, v, 1.18);
        const alpha = clamp01(0.5 - d / aa);
        rgba[idx] = 255;
        rgba[idx + 1] = 255;
        rgba[idx + 2] = 255;
        rgba[idx + 3] = Math.round(alpha * 255);
        continue;
      }

      // Full-color Swiss Terminal icon: deep charcoal rounded tile (#121417) + crisp border + #f3f4f2 NX monogram
      const tileSdf = roundedRectSdf(u, v, 0.5, 0.5, 0.46, 0.46, 0.19);
      const tileAlpha = clamp01(0.5 - tileSdf / aa);

      // Subtle inner border ring
      const borderMask = clamp01(1 - Math.abs(tileSdf + 0.014) / (0.012 + aa));

      // NX monogram
      const nxSdf = nxMonogramSdf(u, v, 0.92);
      const nxAlpha = clamp01(0.5 - nxSdf / aa);

      // Base tile color #121417
      let r = 18;
      let g = 20;
      let b = 23;

      // Subtle border #2f3642
      r = r + (47 - r) * borderMask * 0.7;
      g = g + (54 - g) * borderMask * 0.7;
      b = b + (66 - b) * borderMask * 0.7;

      // Crisp Swiss ink #f3f4f2
      r = r + (243 - r) * nxAlpha;
      g = g + (244 - g) * nxAlpha;
      b = b + (242 - b) * nxAlpha;

      rgba[idx] = Math.round(r);
      rgba[idx + 1] = Math.round(g);
      rgba[idx + 2] = Math.round(b);
      rgba[idx + 3] = Math.round(tileAlpha * 255);
    }
  }

  return encodePng(size, size, rgba);
}

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'nexus-icon-192.png'), renderIcon(192, false));
fs.writeFileSync(path.join(outDir, 'nexus-icon-512.png'), renderIcon(512, false));
fs.writeFileSync(path.join(outDir, 'nexus-badge-96.png'), renderIcon(96, true));
console.log('[NEXUS] Generated PWA & notification icons in client/public/');
