#!/usr/bin/env node
'use strict';

const zlib = require('zlib');
const fs   = require('fs');
const path = require('path');

const SIZE = 72;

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

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf  = Buffer.allocUnsafe(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf  = Buffer.allocUnsafe(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePNG(pixels) {
  const sig      = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrData = Buffer.allocUnsafe(13);
  ihdrData.writeUInt32BE(SIZE, 0);
  ihdrData.writeUInt32BE(SIZE, 4);
  ihdrData[8] = 8; ihdrData[9] = 2; ihdrData[10] = 0; ihdrData[11] = 0; ihdrData[12] = 0;

  const raw = Buffer.allocUnsafe(SIZE * (1 + SIZE * 3));
  for (let y = 0; y < SIZE; y++) {
    raw[y * (1 + SIZE * 3)] = 0;
    for (let x = 0; x < SIZE; x++) {
      const s = (y * SIZE + x) * 3;
      const d = y * (1 + SIZE * 3) + 1 + x * 3;
      raw[d] = pixels[s]; raw[d + 1] = pixels[s + 1]; raw[d + 2] = pixels[s + 2];
    }
  }

  return Buffer.concat([sig, makeChunk('IHDR', ihdrData), makeChunk('IDAT', zlib.deflateSync(raw)), makeChunk('IEND', Buffer.alloc(0))]);
}

function px(p, x, y, r, g, b) {
  if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return;
  const i = (y * SIZE + x) * 3;
  p[i] = r; p[i + 1] = g; p[i + 2] = b;
}

function fill(p, r, g, b) {
  for (let i = 0; i < SIZE * SIZE * 3; i += 3) { p[i] = r; p[i + 1] = g; p[i + 2] = b; }
}

function rect(p, x1, y1, x2, y2, r, g, b) {
  for (let y = y1; y <= y2; y++)
    for (let x = x1; x <= x2; x++)
      px(p, x, y, r, g, b);
}

function border(p, x1, y1, x2, y2, r, g, b) {
  for (let x = x1; x <= x2; x++) { px(p, x, y1, r, g, b); px(p, x, y2, r, g, b); }
  for (let y = y1; y <= y2; y++) { px(p, x1, y, r, g, b); px(p, x2, y, r, g, b); }
}

function iconPixels() {
  const p = new Uint8Array(SIZE * SIZE * 3);
  fill(p, 15, 15, 25);

  // Three stacked "cards" suggesting profile layers
  // Back card (dimmed)
  rect(p,   18, 16, 57, 50, 30, 30, 50);
  border(p, 18, 16, 57, 50, 50, 50, 80);

  // Middle card (slightly offset)
  rect(p,   13, 20, 52, 54, 35, 35, 60);
  border(p, 13, 20, 52, 54, 60, 60, 100);

  // Front card (active, bright blue)
  rect(p,   8, 24, 47, 58, 25, 45, 90);
  border(p, 8, 24, 47, 58, 80, 130, 220);

  // Rotary arrow hint on the right (→ cycle indicator)
  const ax = 55, ay = 36;
  // Clockwise arc dots
  for (let a = -60; a <= 60; a += 20) {
    const rad = a * Math.PI / 180;
    const dx  = Math.round(Math.sin(rad) * 8);
    const dy  = Math.round(-Math.cos(rad) * 8);
    px(p, ax + dx, ay + dy, 100, 160, 255);
    px(p, ax + dx + 1, ay + dy, 80, 130, 200);
  }
  // Arrowhead at bottom of arc
  px(p, ax + 7, ay + 8,  100, 160, 255);
  px(p, ax + 8, ay + 7,  100, 160, 255);
  px(p, ax + 8, ay + 9,  100, 160, 255);

  return p;
}

const imagesDir = path.join(__dirname, 'images');
if (!fs.existsSync(imagesDir)) fs.mkdirSync(imagesDir, { recursive: true });

fs.writeFileSync(path.join(imagesDir, 'icon.png'), encodePNG(iconPixels()));
console.log('Created images/icon.png');
console.log('Setup complete.');
