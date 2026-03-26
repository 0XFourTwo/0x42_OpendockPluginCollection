'use strict';

/**
 * Generates images/icon.png for the App Launcher plugin.
 * Run once: node setup.js
 */

const fs   = require('fs');
const path = require('path');

const SIZE = 72;
const buf  = Buffer.alloc(SIZE * SIZE * 4, 0);

function setPixel(x, y, r, g, b, a = 255) {
  if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return;
  const off = (y * SIZE + x) * 4;
  buf[off]     = r;
  buf[off + 1] = g;
  buf[off + 2] = b;
  buf[off + 3] = a;
}

// Dark background
for (let y = 0; y < SIZE; y++)
  for (let x = 0; x < SIZE; x++)
    setPixel(x, y, 15, 15, 25, 255);

// Filled rounded rectangle helper
function fillRoundRect(x0, y0, w, h, r, R, G, B, A = 255) {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      // Check corner roundness
      const cx = x < x0 + r ? x0 + r : (x > x0 + w - 1 - r ? x0 + w - 1 - r : x);
      const cy = y < y0 + r ? y0 + r : (y > y0 + h - 1 - r ? y0 + h - 1 - r : y);
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy <= r * r) {
        setPixel(x, y, R, G, B, A);
      }
    }
  }
}

// Filled triangle (right-pointing arrow = "launch")
function fillTriangle(x0, y0, x1, y1, x2, y2, R, G, B, A = 255) {
  const minX = Math.min(x0, x1, x2), maxX = Math.max(x0, x1, x2);
  const minY = Math.min(y0, y1, y2), maxY = Math.max(y0, y1, y2);
  function sign(px, py, ax, ay, bx, by) {
    return (px - bx) * (ay - by) - (ax - bx) * (py - by);
  }
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const d0 = sign(x, y, x0, y0, x1, y1);
      const d1 = sign(x, y, x1, y1, x2, y2);
      const d2 = sign(x, y, x2, y2, x0, y0);
      const hasNeg = (d0 < 0) || (d1 < 0) || (d2 < 0);
      const hasPos = (d0 > 0) || (d1 > 0) || (d2 > 0);
      if (!(hasNeg && hasPos)) setPixel(x, y, R, G, B, A);
    }
  }
}

// Draw four small app tiles in a 2×2 grid (representing a launcher/menu)
const tileColor  = [0x33, 0x66, 0xAA];
const tilePositions = [[10, 10], [40, 10], [10, 40], [40, 40]];
for (const [tx, ty] of tilePositions) {
  fillRoundRect(tx, ty, 22, 22, 4, tileColor[0], tileColor[1], tileColor[2]);
}

// Highlight bottom-right tile slightly brighter (the "selected" app)
fillRoundRect(40, 40, 22, 22, 4, 0x44, 0x88, 0xFF);

// Right-pointing play arrow on the highlighted tile
fillTriangle(46, 46, 46, 58, 56, 52, 0xFF, 0xFF, 0xFF, 230);

/* ------------------------------------------------------------------ */
/*  Minimal PNG encoder (no external deps)                             */
/* ------------------------------------------------------------------ */

function writePng(filename, width, height, pixels) {
  const crc32 = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      table[i] = c;
    }
    return (buf, off, len) => {
      let c = 0xFFFFFFFF;
      for (let i = off; i < off + len; i++) c = table[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
      return (c ^ 0xFFFFFFFF) >>> 0;
    };
  })();

  function chunk(type, data) {
    const len = data.length;
    const out = Buffer.alloc(12 + len);
    out.writeUInt32BE(len, 0);
    out.write(type, 4, 'ascii');
    data.copy(out, 8);
    const crc = crc32(out, 4, 4 + len);
    out.writeUInt32BE(crc, 8 + len);
    return out;
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = ihdr[11] = ihdr[12] = 0;

  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 4)] = 0;
    pixels.copy(raw, y * (1 + width * 4) + 1, y * width * 4, (y + 1) * width * 4);
  }

  const BSIZE = 65535;
  const blocks = [];
  for (let i = 0; i < raw.length; i += BSIZE) {
    const slice = raw.slice(i, Math.min(i + BSIZE, raw.length));
    const last  = (i + BSIZE >= raw.length) ? 1 : 0;
    const block = Buffer.alloc(5 + slice.length);
    block[0] = last;
    block.writeUInt16LE(slice.length, 1);
    block.writeUInt16LE(~slice.length & 0xFFFF, 3);
    slice.copy(block, 5);
    blocks.push(block);
  }
  let s1 = 1, s2 = 0;
  for (const b of blocks) {
    for (let i = 5; i < b.length; i++) { s1 = (s1 + b[i]) % 65521; s2 = (s2 + s1) % 65521; }
  }
  const adler = Buffer.alloc(4);
  adler.writeUInt32BE((s2 << 16 | s1) >>> 0, 0);
  const deflate = Buffer.concat([Buffer.from([0x78, 0x01]), ...blocks, adler]);

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  fs.writeFileSync(filename, Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', deflate), chunk('IEND', Buffer.alloc(0))]));
}

const imgDir = path.join(__dirname, 'images');
if (!fs.existsSync(imgDir)) fs.mkdirSync(imgDir);
writePng(path.join(imgDir, 'icon.png'), SIZE, SIZE, buf);
console.log('Generated images/icon.png');
