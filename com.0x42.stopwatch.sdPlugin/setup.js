#!/usr/bin/env node
'use strict';

const zlib = require('zlib');
const fs   = require('fs');
const path = require('path');

const SIZE = 72;

/* ---- PNG encoder (same as other plugins) ---- */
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
  const lenBuf  = Buffer.allocUnsafe(4); lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf  = Buffer.allocUnsafe(4); crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePNG(pixels) {
  const sig      = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrData = Buffer.allocUnsafe(13);
  ihdrData.writeUInt32BE(SIZE, 0); ihdrData.writeUInt32BE(SIZE, 4);
  ihdrData[8] = 8; ihdrData[9] = 2; ihdrData[10] = 0; ihdrData[11] = 0; ihdrData[12] = 0;
  const raw = Buffer.allocUnsafe(SIZE * (1 + SIZE * 3));
  for (let y = 0; y < SIZE; y++) {
    raw[y * (1 + SIZE * 3)] = 0;
    for (let x = 0; x < SIZE; x++) {
      const s = (y * SIZE + x) * 3, d = y * (1 + SIZE * 3) + 1 + x * 3;
      raw[d] = pixels[s]; raw[d + 1] = pixels[s + 1]; raw[d + 2] = pixels[s + 2];
    }
  }
  return Buffer.concat([sig, makeChunk('IHDR', ihdrData), makeChunk('IDAT', zlib.deflateSync(raw)), makeChunk('IEND', Buffer.alloc(0))]);
}

/* ---- Drawing helpers ---- */
function px(p, x, y, r, g, b) {
  if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return;
  const i = (y * SIZE + x) * 3; p[i] = r; p[i+1] = g; p[i+2] = b;
}
function fill(p, r, g, b) { for (let i = 0; i < SIZE*SIZE*3; i += 3) { p[i]=r; p[i+1]=g; p[i+2]=b; } }
function rect(p, x1, y1, x2, y2, r, g, b) {
  for (let y = y1; y <= y2; y++) for (let x = x1; x <= x2; x++) px(p, x, y, r, g, b);
}
function fillCircle(p, cx, cy, radius, r, g, b) {
  for (let y = cy - radius; y <= cy + radius; y++)
    for (let x = cx - radius; x <= cx + radius; x++)
      if ((x-cx)*(x-cx)+(y-cy)*(y-cy) <= radius*radius) px(p, x, y, r, g, b);
}
function ring(p, cx, cy, rOuter, rInner, r, g, b) {
  for (let y = cy - rOuter; y <= cy + rOuter; y++)
    for (let x = cx - rOuter; x <= cx + rOuter; x++) {
      const d2 = (x-cx)*(x-cx)+(y-cy)*(y-cy);
      if (d2 >= rInner*rInner && d2 <= rOuter*rOuter) px(p, x, y, r, g, b);
    }
}
function line(p, x0, y0, x1, y1, r, g, b) {
  let dx = Math.abs(x1-x0), dy = Math.abs(y1-y0);
  let sx = x0<x1?1:-1, sy = y0<y1?1:-1, err = dx-dy;
  for (;;) {
    px(p, x0, y0, r, g, b);
    if (x0===x1 && y0===y1) break;
    const e2 = 2*err;
    if (e2 > -dy) { err-=dy; x0+=sx; }
    if (e2 <  dx) { err+=dx; y0+=sy; }
  }
}

/* ---- Stopwatch icon: green LCD device showing 00:00 + play indicator ---- */
function iconPixels() {
  const p = new Uint8Array(SIZE * SIZE * 3);
  fill(p, 15, 15, 25);

  // Green bezel/screen — same structure as clock icon
  const [BZR, BZG, BZB] = [28, 85, 52];
  const [SCR, SCG, SCB] = [8,  18, 12];
  const [HLR, HLG, HLB] = [60, 160, 92];
  const [ACR, ACG, ACB] = [62, 220, 115];
  const [DMR, DMG, DMB] = [22,  75, 42];

  rect(p,  5,  8, 67, 64, BZR, BZG, BZB);
  rect(p,  8, 11, 64, 61, SCR, SCG, SCB);
  for (let x =  5; x <= 67; x++) px(p, x,  8, HLR, HLG, HLB);
  for (let y =  8; y <= 64; y++) px(p,  5, y, HLR, HLG, HLB);

  // 7-segment digit (identical to clock icon helper)
  const W = 7, H = 14;
  function digit(ox, oy, r, g, b) {
    rect(p, ox,         oy,          ox + W - 1, oy + 1,      r, g, b);
    rect(p, ox,         oy + H / 2,  ox + W - 1, oy + H/2+1, r, g, b);
    rect(p, ox,         oy + H - 1,  ox + W - 1, oy + H,     r, g, b);
    rect(p, ox,         oy,          ox + 1,      oy + H/2,   r, g, b);
    rect(p, ox + W - 2, oy,          ox + W - 1,  oy + H/2,   r, g, b);
    rect(p, ox,         oy + H/2,    ox + 1,      oy + H,     r, g, b);
    rect(p, ox + W - 2, oy + H/2,    ox + W - 1,  oy + H,     r, g, b);
  }

  // MM:SS display — centred in screen width (x 8–64)
  const TIME_Y = 16;
  digit(10, TIME_Y, ACR, ACG, ACB);  // M1
  digit(20, TIME_Y, ACR, ACG, ACB);  // M2
  rect(p, 30, TIME_Y + 3,  31, TIME_Y + 4,  ACR, ACG, ACB);
  rect(p, 30, TIME_Y + 9,  31, TIME_Y + 10, ACR, ACG, ACB);
  digit(34, TIME_Y, ACR, ACG, ACB);  // S1
  digit(44, TIME_Y, ACR, ACG, ACB);  // S2

  // ".0" tenths indicator (top-right, small and dim)
  rect(p, 53, TIME_Y + H - 1, 54, TIME_Y + H, DMR, DMG, DMB);
  rect(p, 57, TIME_Y + 7,  61, TIME_Y + 8,  DMR, DMG, DMB);
  rect(p, 57, TIME_Y + 14, 61, TIME_Y + 15, DMR, DMG, DMB);
  rect(p, 57, TIME_Y + 7,  58, TIME_Y + 15, DMR, DMG, DMB);
  rect(p, 60, TIME_Y + 7,  61, TIME_Y + 15, DMR, DMG, DMB);

  // Separator line
  rect(p, 11, 34, 61, 34, DMR, DMG, DMB);

  // Play ▶ triangle — right-pointing, lower screen area
  for (let x = 13; x <= 29; x++) {
    const halfH = Math.round(9 * (1 - (x - 13) / 16));
    for (let y = 48 - halfH; y <= 48 + halfH; y++) px(p, x, y, ACR, ACG, ACB);
  }

  // Pause ‖ bars (dim) — indicates this can also pause
  rect(p, 37, 39, 41, 57, DMR, DMG, DMB);
  rect(p, 45, 39, 49, 57, DMR, DMG, DMB);

  // Scanline effect
  for (let y = 12; y <= 60; y += 2)
    for (let x = 9; x <= 63; x++) {
      const i = (y * SIZE + x) * 3;
      p[i] = Math.max(0, p[i] - 6); p[i+1] = Math.max(0, p[i+1] - 6); p[i+2] = Math.max(0, p[i+2] - 6);
    }

  return p;
}

const imagesDir = path.join(__dirname, 'images');
if (!fs.existsSync(imagesDir)) fs.mkdirSync(imagesDir, { recursive: true });
fs.writeFileSync(path.join(imagesDir, 'icon.png'), encodePNG(iconPixels()));
console.log('Created images/icon.png');
console.log('Setup complete.');
