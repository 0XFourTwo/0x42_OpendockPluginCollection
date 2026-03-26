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

function line(p, x0, y0, x1, y1, r, g, b) {
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  while (true) {
    px(p, x0, y0, r, g, b);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x0 += sx; }
    if (e2 <  dx) { err += dx; y0 += sy; }
  }
}

function circle(p, cx, cy, radius, r, g, b) {
  for (let a = 0; a < 360; a++) {
    const rad = a * Math.PI / 180;
    px(p, Math.round(cx + Math.cos(rad) * radius), Math.round(cy + Math.sin(rad) * radius), r, g, b);
  }
}

function iconPixels() {
  const p = new Uint8Array(SIZE * SIZE * 3);
  fill(p, 15, 15, 25);

  // Rotary dial outer ring
  circle(p, 36, 36, 30, 60, 80, 140);
  circle(p, 36, 36, 29, 40, 60, 110);

  // Up arrow (scroll half — blue)
  line(p, 36, 16, 36, 30, 68, 153, 255);  // shaft up
  line(p, 36, 16, 30, 22, 68, 153, 255);  // left head
  line(p, 36, 16, 42, 22, 68, 153, 255);  // right head

  // Down arrow (scroll half — blue)
  line(p, 36, 56, 36, 42, 68, 153, 255);  // shaft down
  line(p, 36, 56, 30, 50, 68, 153, 255);  // left head
  line(p, 36, 56, 42, 50, 68, 153, 255);  // right head

  // Center dot
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++)
      px(p, 36 + dx, 36 + dy, 255, 153, 68);

  return p;
}

const imagesDir = path.join(__dirname, 'images');
if (!fs.existsSync(imagesDir)) fs.mkdirSync(imagesDir, { recursive: true });

fs.writeFileSync(path.join(imagesDir, 'icon.png'), encodePNG(iconPixels()));
console.log('Created images/icon.png');
console.log('Setup complete.');
