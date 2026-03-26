#!/usr/bin/env node
'use strict';

const zlib = require('zlib');
const fs   = require('fs');
const path = require('path');

const SIZE = 72;

/* ---- PNG encoder ---- */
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
  const sig = Buffer.from([137,80,78,71,13,10,26,10]);
  const ihdrData = Buffer.allocUnsafe(13);
  ihdrData.writeUInt32BE(SIZE,0); ihdrData.writeUInt32BE(SIZE,4);
  ihdrData[8]=8; ihdrData[9]=2; ihdrData[10]=0; ihdrData[11]=0; ihdrData[12]=0;
  const raw = Buffer.allocUnsafe(SIZE*(1+SIZE*3));
  for (let y=0;y<SIZE;y++) {
    raw[y*(1+SIZE*3)]=0;
    for (let x=0;x<SIZE;x++) {
      const s=(y*SIZE+x)*3, d=y*(1+SIZE*3)+1+x*3;
      raw[d]=pixels[s]; raw[d+1]=pixels[s+1]; raw[d+2]=pixels[s+2];
    }
  }
  return Buffer.concat([sig, makeChunk('IHDR',ihdrData), makeChunk('IDAT',zlib.deflateSync(raw)), makeChunk('IEND',Buffer.alloc(0))]);
}

/* ---- Drawing helpers ---- */
function px(p,x,y,r,g,b){ if(x<0||x>=SIZE||y<0||y>=SIZE) return; const i=(y*SIZE+x)*3; p[i]=r;p[i+1]=g;p[i+2]=b; }
function fill(p,r,g,b){ for(let i=0;i<SIZE*SIZE*3;i+=3){p[i]=r;p[i+1]=g;p[i+2]=b;} }
function fillCircle(p,cx,cy,radius,r,g,b){
  for(let y=cy-radius;y<=cy+radius;y++)
    for(let x=cx-radius;x<=cx+radius;x++)
      if((x-cx)*(x-cx)+(y-cy)*(y-cy)<=radius*radius) px(p,x,y,r,g,b);
}
function ring(p,cx,cy,ro,ri,r,g,b){
  for(let y=cy-ro;y<=cy+ro;y++)
    for(let x=cx-ro;x<=cx+ro;x++){
      const d2=(x-cx)*(x-cx)+(y-cy)*(y-cy);
      if(d2>=ri*ri&&d2<=ro*ro) px(p,x,y,r,g,b);
    }
}
function line(p,x0,y0,x1,y1,r,g,b){
  let dx=Math.abs(x1-x0),dy=Math.abs(y1-y0),sx=x0<x1?1:-1,sy=y0<y1?1:-1,err=dx-dy;
  for(;;){
    px(p,x0,y0,r,g,b);
    if(x0===x1&&y0===y1) break;
    const e2=2*err;
    if(e2>-dy){err-=dy;x0+=sx;}
    if(e2<dx){err+=dx;y0+=sy;}
  }
}
function rect(p,x1,y1,x2,y2,r,g,b){
  for(let y=y1;y<=y2;y++) for(let x=x1;x<=x2;x++) px(p,x,y,r,g,b);
}

/* ---- Weather icon: amber LCD device — sun (upper) + cloud (lower) ---- */
function iconPixels() {
  const p = new Uint8Array(SIZE * SIZE * 3);
  fill(p, 15, 15, 25);

  // Amber bezel/screen
  const [BZR, BZG, BZB] = [112, 80, 18];
  const [SCR, SCG, SCB] = [18,  14,  5];
  const [HLR, HLG, HLB] = [198, 148, 58];
  const [ACR, ACG, ACB] = [255, 178, 30];
  const [DMR, DMG, DMB] = [108,  76, 16];

  rect(p,  5,  8, 67, 64, BZR, BZG, BZB);
  rect(p,  8, 11, 64, 61, SCR, SCG, SCB);
  for (let x =  5; x <= 67; x++) px(p, x,  8, HLR, HLG, HLB);
  for (let y =  8; y <= 64; y++) px(p,  5, y, HLR, HLG, HLB);

  // Sun disc — upper half of screen
  const SX = 36, SY = 27;
  fillCircle(p, SX, SY, 9, ACR, ACG, ACB);

  // 8 rays, 2px wide for cardinal directions
  for (let i = 0; i < 8; i++) {
    const ang = i * 45 * Math.PI / 180;
    const r1 = 12, r2 = 16;
    const x1 = Math.round(SX + r1 * Math.cos(ang)), y1 = Math.round(SY + r1 * Math.sin(ang));
    const x2 = Math.round(SX + r2 * Math.cos(ang)), y2 = Math.round(SY + r2 * Math.sin(ang));
    line(p, x1, y1, x2, y2, ACR, ACG, ACB);
    if (i % 2 === 0) {
      const nx = Math.round(-Math.sin(ang)), ny = Math.round(Math.cos(ang));
      line(p, x1+nx, y1+ny, x2+nx, y2+ny, ACR, ACG, ACB);
    }
  }

  // Separator
  rect(p, 11, 42, 61, 42, DMR, DMG, DMB);

  // Cloud (lower half) — three overlapping circles, dim amber-grey
  const [CLR, CLG, CLB] = [85, 95, 105];
  fillCircle(p, 22, 55, 7, CLR, CLG, CLB);
  fillCircle(p, 33, 51, 7, CLR, CLG, CLB);
  fillCircle(p, 44, 55, 7, CLR, CLG, CLB);
  rect(p, 15, 55, 51, 60, CLR, CLG, CLB);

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
