'use strict';

/**
 * setup.js — One-time setup for the IR Control plugin.
 *
 * Run this once after cloning / installing the plugin:
 *
 *   node setup.js
 *
 * What it does:
 *   1. Installs the Python dependency: tinytuya
 *      (pip / pip3 / py -m pip, depending on platform)
 *   2. Installs the Node.js dependency: ws
 *      (npm install, inside this directory)
 *   3. Generates images/icon.png
 *
 * Requirements:
 *   - Node.js 16+ (comes with OpenDeck / Stream Deck software)
 *   - Python 3.8+ with pip available on PATH
 *
 * Platform support: Windows, macOS, Linux.
 */

const fs            = require('fs');
const path          = require('path');
const { execSync }  = require('child_process');

const isWin = process.platform === 'win32';

/* ------------------------------------------------------------------ */
/*  1. Install Python dependency (tinytuya)                            */
/* ------------------------------------------------------------------ */

console.log('── Installing Python dependencies ──────────────────────────────');

const pipCandidates = isWin
  ? [['py', ['-m', 'pip', 'install', 'tinytuya']],
     ['python', ['-m', 'pip', 'install', 'tinytuya']]]
  : [['pip3', ['install', 'tinytuya']],
     ['python3', ['-m', 'pip', 'install', 'tinytuya']],
     ['pip', ['install', 'tinytuya']]];

let pipOk = false;
for (const [cmd, args] of pipCandidates) {
  try {
    execSync([cmd, ...args].join(' '), { stdio: 'inherit' });
    pipOk = true;
    break;
  } catch (_) {}
}

if (!pipOk) {
  console.error(
    '\nERROR: Could not install tinytuya via pip.\n' +
    'Make sure Python 3 and pip are installed and on your PATH, then run:\n' +
    (isWin ? '  py -m pip install tinytuya' : '  pip3 install tinytuya')
  );
  process.exitCode = 1;
} else {
  console.log('tinytuya installed.\n');
}

/* ------------------------------------------------------------------ */
/*  2. Install Node.js dependency (ws)                                 */
/* ------------------------------------------------------------------ */

console.log('── Installing Node.js dependencies ─────────────────────────────');

try {
  execSync('npm install', { cwd: __dirname, stdio: 'inherit' });
  console.log('npm install done.\n');
} catch (e) {
  console.error(
    '\nERROR: npm install failed.\n' +
    'Make sure Node.js and npm are on your PATH.\n'
  );
  process.exitCode = 1;
}

/* ------------------------------------------------------------------ */
/*  3. Generate images/icon.png                                        */
/* ------------------------------------------------------------------ */

console.log('── Generating icon ──────────────────────────────────────────────');

const SIZE = 72;

const imgDir = path.join(__dirname, 'images');
if (!fs.existsSync(imgDir)) fs.mkdirSync(imgDir);

const buf = Buffer.alloc(SIZE * SIZE * 4, 0);

function setPixel(x, y, r, g, b, a = 255) {
  if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return;
  const off = (y * SIZE + x) * 4;
  buf[off]     = r;
  buf[off + 1] = g;
  buf[off + 2] = b;
  buf[off + 3] = a;
}

function drawCircle(cx, cy, r, thickness, R, G, B) {
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const dist = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2);
      const d = Math.abs(dist - r);
      if (d < thickness / 2 + 1) {
        const alpha = Math.max(0, Math.min(255, (thickness / 2 + 1 - d) * 200));
        setPixel(x, y, R, G, B, alpha);
      }
    }
  }
}

function drawLine(x0, y0, x1, y1, R, G, B, thick = 1.5) {
  const dx = x1 - x0, dy = y1 - y0;
  const len = Math.sqrt(dx * dx + dy * dy);
  const steps = Math.ceil(len * 2);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = x0 + dx * t;
    const py = y0 + dy * t;
    for (let oy = -Math.ceil(thick); oy <= Math.ceil(thick); oy++) {
      for (let ox = -Math.ceil(thick); ox <= Math.ceil(thick); ox++) {
        const d = Math.sqrt(ox * ox + oy * oy);
        const alpha = Math.max(0, Math.min(255, (thick - d + 0.5) * 255));
        setPixel(Math.round(px + ox), Math.round(py + oy), R, G, B, alpha);
      }
    }
  }
}

// Background: dark navy
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    setPixel(x, y, 15, 15, 25, 255);
  }
}

const cx = SIZE / 2, cy = SIZE / 2;

// Outer ring (blue-ish)
drawCircle(cx, cy, 28, 3, 0x66, 0xAA, 0xFF);

// IR signal arcs (three concentric arcs on the right side, angled 45°)
for (const [r, alpha] of [[10, 255], [16, 200], [22, 140]]) {
  void alpha;
  const startAngle = -Math.PI / 4;
  const endAngle   =  Math.PI / 4;
  const steps = 40;
  for (let i = 0; i < steps; i++) {
    const a0 = startAngle + (endAngle - startAngle) * (i / steps);
    const a1 = startAngle + (endAngle - startAngle) * ((i + 1) / steps);
    const x0 = cx + r * Math.cos(a0) + 4;
    const y0 = cy + r * Math.sin(a0);
    const x1 = cx + r * Math.cos(a1) + 4;
    const y1 = cy + r * Math.sin(a1);
    drawLine(x0, y0, x1, y1, 0x66, 0xAA, 0xFF, 1.2);
  }
}

// IR emitter dot (center-right)
for (let oy = -3; oy <= 3; oy++) {
  for (let ox = -3; ox <= 3; ox++) {
    const d = Math.sqrt(ox * ox + oy * oy);
    if (d <= 3) {
      const a = Math.max(0, Math.min(255, (3 - d + 0.5) * 255));
      setPixel(Math.round(cx + 4 + ox), Math.round(cy + oy), 0xFF, 0xFF, 0xFF, a);
    }
  }
}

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
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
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
  fs.writeFileSync(filename, Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflate),
    chunk('IEND', Buffer.alloc(0)),
  ]));
}

writePng(path.join(imgDir, 'icon.png'), SIZE, SIZE, buf);
console.log('Generated images/icon.png\n');

if (process.exitCode) {
  console.error('Setup completed with errors — see above.');
} else {
  console.log('Setup complete. The plugin is ready to use.');
}
