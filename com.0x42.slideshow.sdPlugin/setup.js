#!/usr/bin/env node
/**
 * setup.js — generates cat.png, dog.png, and icon.png in ./images/
 * No external dependencies required; uses only built-in Node.js modules.
 */
'use strict';

const zlib = require('zlib');
const fs   = require('fs');
const path = require('path');

const SIZE = 72;

/* ------------------------------------------------------------------ */
/*  CRC-32                                                              */
/* ------------------------------------------------------------------ */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

/* ------------------------------------------------------------------ */
/*  PNG encoder                                                         */
/* ------------------------------------------------------------------ */

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf  = Buffer.allocUnsafe(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf  = Buffer.allocUnsafe(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePNG(pixels) {
  /* pixels: Uint8Array of SIZE * SIZE * 3 (RGB, row-major) */
  const sig      = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrData = Buffer.allocUnsafe(13);
  ihdrData.writeUInt32BE(SIZE, 0);
  ihdrData.writeUInt32BE(SIZE, 4);
  ihdrData[8]  = 8; // bit depth
  ihdrData[9]  = 2; // colour type: RGB
  ihdrData[10] = 0; // compression
  ihdrData[11] = 0; // filter
  ihdrData[12] = 0; // interlace

  // Build scanlines (filter byte 0 = None prepended to each row)
  const raw = Buffer.allocUnsafe(SIZE * (1 + SIZE * 3));
  for (let y = 0; y < SIZE; y++) {
    raw[y * (1 + SIZE * 3)] = 0;
    for (let x = 0; x < SIZE; x++) {
      const s = (y * SIZE + x) * 3;
      const d = y * (1 + SIZE * 3) + 1 + x * 3;
      raw[d] = pixels[s]; raw[d + 1] = pixels[s + 1]; raw[d + 2] = pixels[s + 2];
    }
  }

  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdrData),
    makeChunk('IDAT', zlib.deflateSync(raw)),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

/* ------------------------------------------------------------------ */
/*  Drawing primitives                                                  */
/* ------------------------------------------------------------------ */

function px(p, x, y, r, g, b) {
  if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return;
  const i = (y * SIZE + x) * 3;
  p[i] = r; p[i + 1] = g; p[i + 2] = b;
}

function fill(p, r, g, b) {
  for (let i = 0; i < SIZE * SIZE * 3; i += 3) { p[i] = r; p[i + 1] = g; p[i + 2] = b; }
}

function circle(p, cx, cy, rad, r, g, b) {
  const r2 = rad * rad;
  for (let y = Math.max(0, cy - rad); y <= Math.min(SIZE - 1, cy + rad); y++)
    for (let x = Math.max(0, cx - rad); x <= Math.min(SIZE - 1, cx + rad); x++)
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r2) px(p, x, y, r, g, b);
}

function ellipse(p, cx, cy, rx, ry, r, g, b) {
  for (let y = Math.max(0, cy - ry); y <= Math.min(SIZE - 1, cy + ry); y++)
    for (let x = Math.max(0, cx - rx); x <= Math.min(SIZE - 1, cx + rx); x++)
      if ((x - cx) ** 2 / (rx * rx) + (y - cy) ** 2 / (ry * ry) <= 1)
        px(p, x, y, r, g, b);
}

function tri(p, x1, y1, x2, y2, x3, y3, r, g, b) {
  const mnX = Math.max(0, Math.min(x1, x2, x3));
  const mxX = Math.min(SIZE - 1, Math.max(x1, x2, x3));
  const mnY = Math.max(0, Math.min(y1, y2, y3));
  const mxY = Math.min(SIZE - 1, Math.max(y1, y2, y3));
  const side = (px, py, ax, ay, bx, by) => (px - bx) * (ay - by) - (ax - bx) * (py - by);
  for (let qy = mnY; qy <= mxY; qy++)
    for (let qx = mnX; qx <= mxX; qx++) {
      const d1 = side(qx, qy, x1, y1, x2, y2);
      const d2 = side(qx, qy, x2, y2, x3, y3);
      const d3 = side(qx, qy, x3, y3, x1, y1);
      if (!((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0)))
        px(p, qx, qy, r, g, b);
    }
}

/* ------------------------------------------------------------------ */
/*  Cat image                                                           */
/* ------------------------------------------------------------------ */

function catPixels() {
  const p = new Uint8Array(SIZE * SIZE * 3);
  fill(p, 26, 26, 46);                               // dark background

  // Ears (orange triangles)
  tri(p,  12, 28,  20,  8, 30, 26,  255, 153,  51);
  tri(p,  42, 26,  52,  8, 60, 28,  255, 153,  51);
  // Inner ears (pink)
  tri(p,  15, 25,  20, 13, 27, 24,  255, 170, 180);
  tri(p,  45, 24,  52, 13, 57, 25,  255, 170, 180);

  // Face
  circle(p, 36, 40, 26,  255, 153,  51);

  // Eyes (dark with white highlight)
  ellipse(p, 26, 37, 5, 6,  40, 28, 10);
  ellipse(p, 46, 37, 5, 6,  40, 28, 10);
  circle(p, 24, 35, 2, 255, 255, 255);
  circle(p, 44, 35, 2, 255, 255, 255);

  // Nose
  tri(p, 36, 48, 33, 44, 39, 44,  255, 100, 150);

  // Mouth curve (approximated with pixels)
  for (let x = 30; x <= 36; x++) px(p, x, 51 + Math.round((x - 30) * 0.3),  80, 40, 40);
  for (let x = 36; x <= 42; x++) px(p, x, 51 + Math.round((42 - x) * 0.3),  80, 40, 40);

  // Whiskers
  for (let i = 0; i < 15; i++) {
    px(p,  5 + i, 44 - Math.round(i * 0.2),        200, 180, 160);
    px(p,  5 + i, 48,                               200, 180, 160);
    px(p, 52 + i, 44 - Math.round((14 - i) * 0.2), 200, 180, 160);
    px(p, 52 + i, 48,                               200, 180, 160);
  }
  return p;
}

/* ------------------------------------------------------------------ */
/*  Dog image                                                           */
/* ------------------------------------------------------------------ */

function dogPixels() {
  const p = new Uint8Array(SIZE * SIZE * 3);
  fill(p, 26, 26, 46);                               // dark background

  // Floppy ears (behind face, darker brown)
  ellipse(p, 11, 42, 11, 20,  100,  65, 35);
  ellipse(p, 61, 42, 11, 20,  100,  65, 35);

  // Face
  circle(p, 36, 38, 26,  200, 140,  90);

  // Eyes (dark with white highlight)
  circle(p, 26, 33, 5,  50, 30, 10);
  circle(p, 46, 33, 5,  50, 30, 10);
  circle(p, 24, 31, 2,  255, 255, 255);
  circle(p, 44, 31, 2,  255, 255, 255);

  // Snout (lighter patch)
  ellipse(p, 36, 47, 13, 9,  230, 175, 125);

  // Nose
  ellipse(p, 36, 43, 6, 4,  40, 20, 10);

  // Mouth curve
  for (let x = 29; x <= 36; x++) px(p, x, 52 + Math.round((x - 29) * 0.4),  120, 80, 50);
  for (let x = 36; x <= 43; x++) px(p, x, 52 + Math.round((43 - x) * 0.4),  120, 80, 50);

  return p;
}

/* ------------------------------------------------------------------ */
/*  Icon image (split cat / dog)                                        */
/* ------------------------------------------------------------------ */

function iconPixels() {
  const p = new Uint8Array(SIZE * SIZE * 3);
  fill(p, 18, 18, 28);

  function rect(x1, y1, x2, y2, r, g, b) {
    for (let y = Math.max(0, y1); y <= Math.min(SIZE - 1, y2); y++)
      for (let x = Math.max(0, x1); x <= Math.min(SIZE - 1, x2); x++)
        px(p, x, y, r, g, b);
  }
  function hline(y, x1, x2, r, g, b) {
    for (let x = Math.max(0, x1); x <= Math.min(SIZE - 1, x2); x++) px(p, x, y, r, g, b);
  }
  function vline(x, y1, y2, r, g, b) {
    for (let y = Math.max(0, y1); y <= Math.min(SIZE - 1, y2); y++) px(p, x, y, r, g, b);
  }
  function border(x1, y1, x2, y2, r, g, b) {
    hline(y1, x1, x2, r, g, b); hline(y2, x1, x2, r, g, b);
    vline(x1, y1, y2, r, g, b); vline(x2, y1, y2, r, g, b);
  }

  // Back slide (shadow/depth)
  rect(14, 11, 65, 50, 35, 38, 55);
  border(14, 11, 65, 50, 65, 68, 95);

  // Front slide frame border
  rect(7, 5, 61, 47, 55, 58, 88);

  // Photo interior — sky
  rect(9, 7, 59, 28, 22, 32, 75);

  // Photo interior — ground
  rect(9, 29, 59, 45, 28, 48, 28);

  // Mountains
  tri(p,  9, 45,  24, 16,  39, 45,  48, 68, 42);
  tri(p, 33, 45,  49, 20,  59, 45,  42, 62, 38);

  // Snow caps
  tri(p, 17, 26,  24, 16,  31, 26,  215, 220, 232);
  tri(p, 41, 29,  49, 20,  57, 29,  215, 220, 232);

  // Sun
  circle(p, 50, 14, 5, 255, 195, 55);

  // Frame border lines (1px, light blue-grey)
  border(7, 5, 61, 47, 95, 105, 148);

  // Navigation: left arrow <
  tri(p,  5, 59,  13, 53,  13, 65, 145, 150, 180);

  // Navigation: right arrow >
  tri(p, 66, 59,  58, 53,  58, 65, 145, 150, 180);

  // Progress dots
  circle(p, 27, 60, 2,  85,  88, 112);
  circle(p, 36, 60, 3, 125, 138, 188);  // active dot
  circle(p, 45, 60, 2,  85,  88, 112);

  return p;
}

/* ------------------------------------------------------------------ */
/*  Write files                                                         */
/* ------------------------------------------------------------------ */

const imagesDir = path.join(__dirname, 'images');
if (!fs.existsSync(imagesDir)) fs.mkdirSync(imagesDir, { recursive: true });

fs.writeFileSync(path.join(imagesDir, 'cat.png'),  encodePNG(catPixels()));
console.log('Created images/cat.png');

fs.writeFileSync(path.join(imagesDir, 'dog.png'),  encodePNG(dogPixels()));
console.log('Created images/dog.png');

fs.writeFileSync(path.join(imagesDir, 'icon.png'), encodePNG(iconPixels()));
console.log('Created images/icon.png');

console.log('Setup complete.');
