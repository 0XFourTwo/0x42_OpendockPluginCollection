#!/usr/bin/env node
/**
 * setup.js — generates images/icon.png for the DateTime plugin.
 * No external dependencies; uses only built-in Node.js modules.
 */
'use strict';

const zlib = require('zlib');
const fs   = require('fs');
const path = require('path');

const SIZE = 72;

/* ---- CRC-32 ---- */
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

/* ---- PNG encoder ---- */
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

/* ---- Drawing ---- */
function px(p, x, y, r, g, b) {
  if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return;
  const i = (y * SIZE + x) * 3; p[i] = r; p[i + 1] = g; p[i + 2] = b;
}
function fill(p, r, g, b) { for (let i = 0; i < SIZE * SIZE * 3; i += 3) { p[i] = r; p[i+1] = g; p[i+2] = b; } }

function rect(p, x1, y1, x2, y2, r, g, b) {
  for (let y = y1; y <= y2; y++)
    for (let x = x1; x <= x2; x++)
      px(p, x, y, r, g, b);
}

/* ---- DateTime icon ---- */
/*
  Design: a device-like LCD screen showing digital time and date.

  Layout (72×72 px):
    ┌────────────────────────────────┐  <- bezel top
    │  ╔══════════════════════════╗  │  <- screen
    │  ║  ██ ██ : ██ ██           ║  │  <- time row (HH:MM style digit bars)
    │  ║  ─────────────────────   ║  │  <- separator
    │  ║  ▒▒ ▒▒ / ▒▒ ▒▒ / ▒▒ ▒▒  ║  │  <- date row (DD/MM/YY style, dimmer)
    │  ╚══════════════════════════╝  │  <- screen
    └────────────────────────────────┘  <- bezel bottom
*/
function iconPixels() {
  const p = new Uint8Array(SIZE * SIZE * 3);
  fill(p, 15, 15, 25);  // dark navy background

  // ── Bezel ──────────────────────────────────────────────────────────
  // Outer rounded bezel: filled blue rectangle, then punch out interior
  const [BZ_R, BZ_G, BZ_B] = [50, 88, 148];   // steel-blue bezel
  const [SC_R, SC_G, SC_B] = [18, 20, 36];     // dark screen interior

  rect(p,  5,  8, 67, 64, BZ_R, BZ_G, BZ_B);   // bezel fill
  rect(p,  8, 11, 64, 61, SC_R, SC_G, SC_B);    // screen cutout

  // Bezel highlight (top-left edge, 1-px lighter strip)
  const [HL_R, HL_G, HL_B] = [80, 125, 195];
  for (let x =  5; x <= 67; x++) px(p, x,  8, HL_R, HL_G, HL_B);
  for (let y =  8; y <= 64; y++) px(p,  5, y, HL_R, HL_G, HL_B);

  // ── 7-segment style digit helper ──────────────────────────────────
  // Draws a simplified 3-bar digit (top / middle / bottom horizontal bars)
  // at pixel origin (ox, oy), bar width W, bar height 2, total height H
  const W = 7, H = 14;
  function digit(ox, oy, r, g, b) {
    rect(p, ox,         oy,          ox + W - 1, oy + 1,      r, g, b); // top
    rect(p, ox,         oy + H / 2,  ox + W - 1, oy + H/2+1, r, g, b); // mid
    rect(p, ox,         oy + H - 1,  ox + W - 1, oy + H,     r, g, b); // bot
    // left & right verticals to make it look more like a digit
    rect(p, ox,         oy,          ox + 1,      oy + H/2,   r, g, b); // top-left
    rect(p, ox + W - 2, oy,          ox + W - 1,  oy + H/2,   r, g, b); // top-right
    rect(p, ox,         oy + H/2,    ox + 1,      oy + H,     r, g, b); // bot-left
    rect(p, ox + W - 2, oy + H/2,    ox + W - 1,  oy + H,     r, g, b); // bot-right
  }

  // ── Time row: HH : MM ──────────────────────────────────────────────
  const [TR, TG, TB] = [102, 170, 255]; // #66AAFF — bright blue time digits
  const TIME_Y = 16;

  digit(10, TIME_Y, TR, TG, TB);  // H1
  digit(20, TIME_Y, TR, TG, TB);  // H2

  // Colon (two square dots between hours and minutes)
  rect(p, 30, TIME_Y + 3,  31, TIME_Y + 4,  TR, TG, TB);
  rect(p, 30, TIME_Y + 9,  31, TIME_Y + 10, TR, TG, TB);

  digit(34, TIME_Y, TR, TG, TB);  // M1
  digit(44, TIME_Y, TR, TG, TB);  // M2

  // AM/PM dot indicator (tiny square, top-right of time area)
  rect(p, 56, TIME_Y,     58, TIME_Y + 2,  TR, TG, TB);   // top dot (AM)
  rect(p, 56, TIME_Y + 5, 58, TIME_Y + 7,  40, 65, 100);  // bot dot (PM, dimmed)

  // ── Separator line ─────────────────────────────────────────────────
  const SEP_Y = 34;
  rect(p, 11, SEP_Y, 61, SEP_Y, 40, 65, 100);  // dim horizontal rule

  // ── Date row: DD / MM / YY ─────────────────────────────────────────
  // Smaller, dimmer digits for date (W=5, H=10)
  const [DR, DG, DB] = [75, 120, 185];  // dimmer blue
  const DATE_Y = 38;
  const DW = 5, DH = 10;

  function smallDigit(ox, oy, r, g, b) {
    rect(p, ox,          oy,          ox + DW - 1, oy + 1,        r, g, b);
    rect(p, ox,          oy + DH / 2, ox + DW - 1, oy + DH/2 + 1, r, g, b);
    rect(p, ox,          oy + DH - 1, ox + DW - 1, oy + DH,      r, g, b);
    rect(p, ox,          oy,          ox + 1,       oy + DH/2,    r, g, b);
    rect(p, ox + DW - 2, oy,          ox + DW - 1,  oy + DH/2,    r, g, b);
    rect(p, ox,          oy + DH/2,   ox + 1,       oy + DH,      r, g, b);
    rect(p, ox + DW - 2, oy + DH/2,   ox + DW - 1,  oy + DH,      r, g, b);
  }

  smallDigit(10, DATE_Y, DR, DG, DB);  // D1
  smallDigit(17, DATE_Y, DR, DG, DB);  // D2
  // slash
  px(p, 23, DATE_Y + DH,     DR, DG, DB);
  px(p, 24, DATE_Y + DH - 3, DR, DG, DB);
  px(p, 24, DATE_Y + DH - 2, DR, DG, DB);
  px(p, 25, DATE_Y + DH - 5, DR, DG, DB);
  px(p, 25, DATE_Y + DH - 4, DR, DG, DB);
  smallDigit(27, DATE_Y, DR, DG, DB);  // M1
  smallDigit(34, DATE_Y, DR, DG, DB);  // M2
  // slash
  px(p, 40, DATE_Y + DH,     DR, DG, DB);
  px(p, 41, DATE_Y + DH - 3, DR, DG, DB);
  px(p, 41, DATE_Y + DH - 2, DR, DG, DB);
  px(p, 42, DATE_Y + DH - 5, DR, DG, DB);
  px(p, 42, DATE_Y + DH - 4, DR, DG, DB);
  smallDigit(44, DATE_Y, DR, DG, DB);  // Y1
  smallDigit(51, DATE_Y, DR, DG, DB);  // Y2

  // ── Subtle scanline effect (every other row slightly darker inside screen) ──
  for (let y = 12; y <= 60; y += 2) {
    for (let x = 9; x <= 63; x++) {
      const i = (y * SIZE + x) * 3;
      p[i]   = Math.max(0, p[i]   - 6);
      p[i+1] = Math.max(0, p[i+1] - 6);
      p[i+2] = Math.max(0, p[i+2] - 6);
    }
  }

  return p;
}

/* ---- Write ---- */
const imagesDir = path.join(__dirname, 'images');
if (!fs.existsSync(imagesDir)) fs.mkdirSync(imagesDir, { recursive: true });
fs.writeFileSync(path.join(imagesDir, 'icon.png'), encodePNG(iconPixels()));
console.log('Created images/icon.png');
console.log('Setup complete.');
