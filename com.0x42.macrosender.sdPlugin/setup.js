'use strict';

/**
 * Generates images/icon.png for the Macro Sender plugin.
 * Run once: node setup.js
 */

const fs   = require('fs');
const path = require('path');

const SIZE = 72;
const buf  = Buffer.alloc(SIZE * SIZE * 4, 0);

function setPixel(x, y, r, g, b, a = 255) {
  if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return;
  const off = (y * SIZE + x) * 4;
  buf[off] = r; buf[off+1] = g; buf[off+2] = b; buf[off+3] = a;
}

function fillRect(x0, y0, w, h, r, g, b, a = 255) {
  for (let y = y0; y < y0 + h; y++)
    for (let x = x0; x < x0 + w; x++)
      setPixel(x, y, r, g, b, a);
}

function fillRoundRect(x0, y0, w, h, rad, r, g, b, a = 255) {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const cx = x < x0 + rad ? x0 + rad : (x > x0 + w - 1 - rad ? x0 + w - 1 - rad : x);
      const cy = y < y0 + rad ? y0 + rad : (y > y0 + h - 1 - rad ? y0 + h - 1 - rad : y);
      const dx = x - cx, dy = y - cy;
      if (dx*dx + dy*dy <= rad*rad) setPixel(x, y, r, g, b, a);
    }
  }
}

// Background
fillRect(0, 0, SIZE, SIZE, 15, 15, 25);

// Keyboard body
fillRoundRect(5, 8, 62, 46, 5, 48, 51, 68);

const K = [15, 17, 28]; // key face colour

// F-key row: 13 tiny keys
for (let i = 0; i < 13; i++) fillRoundRect(7 + i * 4 + (i > 3 ? 2 : 0) + (i > 7 ? 2 : 0), 11, 3, 3, 1, ...K);

// Row 1 (number row): 13 keys  4w x 5h
for (let i = 0; i < 13; i++) fillRoundRect(7 + i * 4 + (i > 0 ? 1 : 0), 16, 3, 4, 1, ...K);

// Row 2 (QWERTY): 12 keys with slight indent
for (let i = 0; i < 12; i++) fillRoundRect(8 + i * 4 + (i > 0 ? 1 : 0), 22, 3, 4, 1, ...K);

// Row 3 (ASDF): 11 keys
for (let i = 0; i < 11; i++) fillRoundRect(9 + i * 4 + (i > 0 ? 1 : 0), 28, 3, 4, 1, ...K);

// Row 4 (ZXCV): 10 keys
for (let i = 0; i < 10; i++) fillRoundRect(10 + i * 4 + (i > 0 ? 1 : 0), 34, 3, 4, 1, ...K);

// Spacebar
fillRoundRect(17, 40, 38, 4, 1, ...K);

// Modifier keys left/right of spacebar
fillRoundRect(7,  40, 8, 4, 1, ...K);
fillRoundRect(57, 40, 8, 4, 1, ...K);

// Blue accent bar at bottom (macro / action indicator)
fillRoundRect(16, 56, 40, 5, 2, 0x44, 0x99, 0xFF);

// Small play arrow inside the accent bar
for (let i = 0; i < 5; i++) {
  const x = 32 + i, len = 5 - i;
  for (let j = 0; j < len * 2 - 1; j++) setPixel(x, 57 + j, 0xDD, 0xEE, 0xFF);
}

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
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'ascii');
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out, 4, 4 + data.length), 8 + data.length);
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
  for (const b of blocks)
    for (let i = 5; i < b.length; i++) { s1 = (s1 + b[i]) % 65521; s2 = (s2 + s1) % 65521; }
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
