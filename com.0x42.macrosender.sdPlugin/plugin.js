'use strict';

const fs   = require('fs');
const path = require('path');
const { spawn } = require('child_process');

/* ------------------------------------------------------------------ */
/*  Logging                                                             */
/* ------------------------------------------------------------------ */

const LOG_DIR  = path.join(__dirname, 'log');
const LOG_FILE = path.join(LOG_DIR, 'debug.log');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

let debugLog = false;

function log(msg) {
  console.log('[MacroSender]', msg);
  if (!debugLog) return;
  try { fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${msg}\n`); } catch (_) {}
}

/* ------------------------------------------------------------------ */
/*  WebSocket                                                           */
/* ------------------------------------------------------------------ */

let WS = null, socket = null;
try { const m = require('ws'); WS = m.WebSocket || m; } catch (_) {}

/* ------------------------------------------------------------------ */
/*  Theme system                                                        */
/* ------------------------------------------------------------------ */

const THEMES = {
  blue:   { primary: '#4499FF', dim: '#334466', sep: '#1a2a3a' },
  green:  { primary: '#44CC88', dim: '#224433', sep: '#1a2a1a' },
  yellow: { primary: '#FFCC44', dim: '#554422', sep: '#2a2010' },
  red:    { primary: '#FF5566', dim: '#441122', sep: '#2a1015' },
  purple: { primary: '#AA66FF', dim: '#332255', sep: '#1a1030' },
  pink:   { primary: '#FF66AA', dim: '#441133', sep: '#2a1020' },
  white:  { primary: '#DDDDDD', dim: '#888888', sep: '#444444' },
  grey:   { primary: '#99AABB', dim: '#445566', sep: '#2a3344' },
  orange: { primary: '#FF9944', dim: '#553322', sep: '#2a1a0a' },
};
const DEFAULT_THEME = 'blue';
function getTheme(t) { return THEMES[t] || THEMES[DEFAULT_THEME]; }

/* ------------------------------------------------------------------ */
/*  Per-context state                                                   */
/* ------------------------------------------------------------------ */

// context → { settings, running }
const contexts = {};

/* ------------------------------------------------------------------ */
/*  Key name tables                                                     */
/* ------------------------------------------------------------------ */

// macOS AppleScript snippets for media/volume keys (Windows handled via WIN_KEY_VK table)

// macOS AppleScript snippets for media/volume keys
const MEDIA_MAC = {
  MUTE:        `set volume with output muted (not (output muted of (get volume settings)))`,
  VOLUMEUP:    `set volume output volume (min 100 ((output volume of (get volume settings)) + 10))`,
  VOLUP:       `set volume output volume (min 100 ((output volume of (get volume settings)) + 10))`,
  VOLUMEDOWN:  `set volume output volume (max 0   ((output volume of (get volume settings)) - 10))`,
  VOLDOWN:     `set volume output volume (max 0   ((output volume of (get volume settings)) - 10))`,
  PLAYPAUSE:   `tell application "Music" to playpause`,
  PLAY:        `tell application "Music" to play`,
  MEDIASTOP:   `tell application "Music" to stop`,
  NEXTTRACK:   `tell application "Music" to next track`,
  NEXT:        `tell application "Music" to next track`,
  PREVTRACK:   `tell application "Music" to previous track`,
  PREV:        `tell application "Music" to previous track`,
};

// Windows Virtual Key codes for keybd_event (modifier-aware, no focus stealing)
const WIN_MOD_VK = {
  CTRL: 0x11, CONTROL: 0x11,
  ALT: 0x12, MENU: 0x12,
  SHIFT: 0x10,
  WIN: 0x5B, CMD: 0x5B, COMMAND: 0x5B, META: 0x5B, SUPER: 0x5B,
};
const WIN_KEY_VK = {
  ENTER: 0x0D, RETURN: 0x0D,
  ESC: 0x1B, ESCAPE: 0x1B,
  TAB: 0x09, SPACE: 0x20,
  BACKSPACE: 0x08, BKSP: 0x08, BS: 0x08,
  DELETE: 0x2E, DEL: 0x2E,
  INSERT: 0x2D, INS: 0x2D,
  HOME: 0x24, END: 0x23,
  PAGEUP: 0x21, PGUP: 0x21,
  PAGEDOWN: 0x22, PGDN: 0x22, PGDOWN: 0x22,
  UP: 0x26, DOWN: 0x28, LEFT: 0x25, RIGHT: 0x27,
  PRINTSCREEN: 0x2C, PRTSC: 0x2C,
  CAPSLOCK: 0x14, NUMLOCK: 0x90, SCROLLLOCK: 0x91,
  PAUSE: 0x13, BREAK: 0x13,
  MUTE: 0xAD, VOLUMEUP: 0xAF, VOLUP: 0xAF, VOLUMEDOWN: 0xAE, VOLDOWN: 0xAE,
  PLAYPAUSE: 0xB3, PLAY: 0xB3, MEDIASTOP: 0xB2,
  NEXTTRACK: 0xB0, NEXT: 0xB0, PREVTRACK: 0xB1, PREV: 0xB1,
};
for (let i = 1; i <= 24; i++) WIN_KEY_VK[`F${i}`] = 0x6F + i;  // F1=0x70..F24=0x87

function comboToVkEvents(combo) {
  const parts = combo.split('+').map(s => s.trim());
  const mods  = [];
  let keyVk   = null;

  for (let i = 0; i < parts.length; i++) {
    const u = parts[i].toUpperCase();
    if (i < parts.length - 1 && WIN_MOD_VK[u] !== undefined) {
      mods.push(WIN_MOD_VK[u]);
    } else {
      if (WIN_KEY_VK[u] !== undefined) {
        keyVk = WIN_KEY_VK[u];
      } else if (parts[i].length === 1) {
        // Single character: map via VkKeyScan (handles shift variants)
        keyVk = parts[i].toUpperCase().charCodeAt(0);
      }
    }
  }
  return { mods, keyVk };
}

// macOS osascript
const MAC_MODS = {
  CTRL: 'control down', CONTROL: 'control down',
  ALT: 'option down',
  SHIFT: 'shift down',
  WIN: 'command down', CMD: 'command down', COMMAND: 'command down', META: 'command down', SUPER: 'command down',
};
// Key codes for non-printable keys (osascript key code N)
const MAC_KEY_CODES = {
  ENTER: 36, RETURN: 36,
  ESC: 53, ESCAPE: 53,
  TAB: 48, SPACE: 49,
  BACKSPACE: 51, BKSP: 51, BS: 51,
  DELETE: 117, DEL: 117,
  HOME: 115, END: 119,
  PAGEUP: 116, PGUP: 116,
  PAGEDOWN: 121, PGDN: 121, PGDOWN: 121,
  UP: 126, DOWN: 125, LEFT: 123, RIGHT: 124,
  CAPSLOCK: 57,
  F1: 122, F2: 120, F3: 99,  F4: 118,
  F5: 96,  F6: 97,  F7: 98,  F8: 100,
  F9: 101, F10: 109, F11: 103, F12: 111,
  F13: 105, F14: 107, F15: 113, F16: 106,
  F17: 64,  F18: 79,  F19: 80,
  PRINTSCREEN: 105, PRTSC: 105,
  INSERT: null, INS: null,     // no Insert on mac
  NUMLOCK: null, SCROLLLOCK: null,
  PAUSE: null, BREAK: null,
};

function comboToOsascript(combo) {
  const parts = combo.split('+').map(s => s.trim());
  const mods  = [];
  let key = null;
  for (let i = 0; i < parts.length; i++) {
    const u = parts[i].toUpperCase();
    if (i < parts.length - 1 && MAC_MODS[u]) {
      mods.push(MAC_MODS[u]);
    } else {
      key = parts[i];
    }
  }
  if (!key) return null;
  const modStr  = mods.length ? ` using {${mods.join(', ')}}` : '';
  const keyCode = MAC_KEY_CODES[key.toUpperCase()];
  if (keyCode === null) return null;  // unsupported key on mac
  if (keyCode !== undefined) return `key code ${keyCode}${modStr}`;
  return `keystroke "${key.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"${modStr}`;
}

/* ------------------------------------------------------------------ */
/*  Macro parser                                                        */
/* ------------------------------------------------------------------ */

/**
 * Parse macro text into a sequence of steps.
 * Each line is one of:
 *   delay:N          — wait N milliseconds
 *   type:text        — type literal text
 *   CTRL+C           — send key combo (modifiers joined with +)
 *   # or / comment   — ignored
 */
function parseMacro(text) {
  const steps = [];
  for (const raw of (text || '').split('\n')) {
    const line = raw.replace(/#.*$/, '').replace(/\/\/.*$/, '').trim();
    if (!line) continue;
    const low = line.toLowerCase();
    if (low.startsWith('delay:')) {
      const ms = parseInt(line.slice(6), 10);
      if (!isNaN(ms) && ms > 0) steps.push({ type: 'delay', ms });
    } else if (low.startsWith('type:')) {
      steps.push({ type: 'type', text: line.slice(5) });
    } else {
      steps.push({ type: 'key', combo: line.trim() });
    }
  }
  return steps;
}

/* ------------------------------------------------------------------ */
/*  Key/type senders                                                    */
/* ------------------------------------------------------------------ */

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function spawnPromise(cmd, args) {
  return new Promise(resolve => {
    log(`  exec: ${cmd} ${args.map(a => `"${a}"`).join(' ')}`);
    const child = spawn(cmd, args);
    let stderr = '';
    child.stderr && child.stderr.on('data', d => { stderr += d.toString(); });
    child.on('close', code => {
      if (code !== 0) log(`  exit ${code}${stderr ? '  stderr: ' + stderr.trim() : ''}`);
      resolve();
    });
    child.on('error', e => { log(`  spawn error: ${e.message}`); resolve(); });
  });
}

const SENDKEYS_PY = path.join(__dirname, 'sendkeys.py');

async function sendKeyLinux(combo) {
  log(`sendKey (linux): python3 sendkeys.py key "${combo}"`);
  await spawnPromise('python3', [SENDKEYS_PY, 'key', combo]);
}

async function sendTypeLinux(text) {
  log(`sendType (linux): python3 sendkeys.py type "${text}"`);
  await spawnPromise('python3', [SENDKEYS_PY, 'type', text]);
}

const KB_TYPE_DEF = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class KB {
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, int extra);
  [DllImport("user32.dll")] public static extern short VkKeyScan(char ch);
}
"@ -ErrorAction SilentlyContinue
`.trim();

// Run a PowerShell script using -EncodedCommand to avoid all escaping issues
function runPowerShell(ps) {
  const encoded = Buffer.from(ps, 'utf16le').toString('base64');
  log(`  ps: ${ps.replace(/\s+/g, ' ').slice(0, 120)}`);
  return new Promise(resolve => {
    const child = spawn('powershell', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded]);
    let stderr = '';
    child.stderr && child.stderr.on('data', d => { stderr += d.toString(); });
    child.on('close', code => {
      if (code !== 0 || stderr) log(`  ps exit=${code}${stderr ? ' stderr: ' + stderr.trim() : ''}`);
      resolve();
    });
    child.on('error', e => { log(`  spawn error: ${e.message}`); resolve(); });
  });
}

// Special combos that Windows blocks from keybd_event injection
const WIN_SPECIAL_COMBOS = {
  'WIN+L': `(Add-Type -Name WinAPI -Namespace Win32 -PassThru -MemberDefinition '[DllImport("user32.dll")] public static extern bool LockWorkStation();' -ErrorAction SilentlyContinue)::LockWorkStation()`,
};

async function sendKeyWindows(combo) {
  const normalized = combo.trim().toUpperCase().split('+').map(p => p.trim()).join('+');

  // Handle protected system combos directly
  const special = WIN_SPECIAL_COMBOS[normalized];
  if (special) {
    log(`sendKey (windows): special combo ${normalized}`);
    return runPowerShell(special);
  }

  const { mods, keyVk } = comboToVkEvents(combo.trim());
  if (keyVk === null) { log(`sendKey (windows): no VK for "${combo}", skipping`); return; }

  log(`sendKey (windows): keybd_event mods=[${mods.map(v => '0x' + v.toString(16)).join(',')}] key=0x${keyVk.toString(16)}`);

  const down = (vk) => `[KB]::keybd_event(${vk}, 0, 0, 0)`;
  const up   = (vk) => `[KB]::keybd_event(${vk}, 0, 2, 0)`;

  const lines = [
    KB_TYPE_DEF,
    ...mods.map(down),
    down(keyVk),
    up(keyVk),
    ...[...mods].reverse().map(up),
  ];
  await runPowerShell(lines.join("\n"));
}

async function sendTypeWindows(text) {
  log(`sendType (windows): keybd_event type "${text}"`);
  // Send each character via VkKeyScan to handle shift variants
  const lines = [KB_TYPE_DEF];
  for (const ch of text) {
    lines.push(
      `$v = [KB]::VkKeyScan([char]${ch.charCodeAt(0)})`,
      `$vk = $v -band 0xFF`,
      `$sh = ($v -shr 8) -band 1`,
      `if ($sh) { [KB]::keybd_event(0x10, 0, 0, 0) }`,
      `[KB]::keybd_event($vk, 0, 0, 0)`,
      `[KB]::keybd_event($vk, 0, 2, 0)`,
      `if ($sh) { [KB]::keybd_event(0x10, 0, 2, 0) }`,
    );
  }
  await runPowerShell(lines.join("\n"));
}

async function sendKeyMac(combo) {
  const mediaScript = MEDIA_MAC[combo.trim().toUpperCase()];
  if (mediaScript) {
    log(`sendKey (mac): media osascript`);
    return spawnPromise('osascript', ['-e', mediaScript]);
  }
  const stmt = comboToOsascript(combo);
  if (!stmt) { log(`sendKey (mac): unsupported combo "${combo}", skipping`); return; }
  log(`sendKey (mac): osascript ${stmt}`);
  const script = `tell application "System Events" to ${stmt}`;
  await spawnPromise('osascript', ['-e', script]);
}

async function sendTypeMac(text) {
  log(`sendType (mac): osascript keystroke "${text}"`);
  const script = `tell application "System Events" to keystroke "${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  await spawnPromise('osascript', ['-e', script]);
}

// Dispatch to platform
async function sendKey(combo)  {
  if (process.platform === 'win32')  return sendKeyWindows(combo);
  if (process.platform === 'darwin') return sendKeyMac(combo);
  return sendKeyLinux(combo);
}
async function sendType(text) {
  if (process.platform === 'win32')  return sendTypeWindows(text);
  if (process.platform === 'darwin') return sendTypeMac(text);
  return sendTypeLinux(text);
}

/* ------------------------------------------------------------------ */
/*  Macro executor                                                      */
/* ------------------------------------------------------------------ */

async function executeMacro(context) {
  const state = contexts[context];
  if (!state) return;
  if (state.running) { log('Macro already running for context, skipping'); return; }

  const steps = parseMacro(state.settings.macro || '');

  if (!steps.length) { log('No steps in macro, nothing to do'); return; }

  log(`Executing macro: ${steps.length} steps`);
  state.running = true;
  renderButton(context);

  try {
    for (const step of steps) {
      if (!contexts[context]) break;  // button removed while running
      if (step.type === 'delay') {
        log(`delay ${step.ms}ms`);
        await sleep(step.ms);
      } else if (step.type === 'type') {
        await sendType(step.text);
      } else if (step.type === 'key') {
        await sendKey(step.combo);
      }
    }
    log('Macro complete');
  } catch (e) {
    log('Macro error: ' + e.message);
  }

  if (contexts[context]) { contexts[context].running = false; }
  renderButton(context);
}

/* ------------------------------------------------------------------ */
/*  Button rendering                                                    */
/* ------------------------------------------------------------------ */

function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderButton(context) {
  const state = contexts[context];
  if (!state) return;

  const showLabel = !!state.settings.show_label;
  const label    = showLabel ? (state.settings.label || 'Macro').trim() : '';
  const iconData = (state.settings.icon_data || '').trim();
  const running  = state.running;
  const t        = getTheme(state.settings && state.settings.theme);

  const bgColor  = running ? '#1a3a1a' : '#0f0f19';
  const keyColor = running ? '#44FF88' : t.primary;
  const txtColor = running ? '#44FF88' : t.primary;

  let inner;

  if (iconData) {
    // Icon mode — image fills most of the button, optional label below
    const imgY = label ? 4  : 10;
    const imgS = label ? 48 : 52;
    const ix   = (72 - imgS) / 2;

    // Chromium blocks nested data URIs, so inline SVG icons directly
    if (iconData.startsWith('data:image/svg+xml;base64,')) {
      try {
        const svgStr  = Buffer.from(iconData.slice('data:image/svg+xml;base64,'.length), 'base64').toString('utf8');
        const vbMatch = svgStr.match(/viewBox="([^"]+)"/);
        const vb      = vbMatch ? vbMatch[1] : '0 0 24 24';
        const content = svgStr.replace(/<\?xml[^>]*\?>/g, '').replace(/<svg[^>]*>/i, '').replace(/<\/svg>\s*$/i, '');
        inner = `<svg x="${ix}" y="${imgY}" width="${imgS}" height="${imgS}" viewBox="${vb}" xmlns="http://www.w3.org/2000/svg">${content}</svg>`;
      } catch (_) {
        inner = `<image href="${escapeXml(iconData)}" x="${ix}" y="${imgY}" width="${imgS}" height="${imgS}"/>`;
      }
    } else {
      inner = `<image href="${escapeXml(iconData)}" x="${ix}" y="${imgY}" width="${imgS}" height="${imgS}"/>`;
    }

    if (label) {
      const disp = label.length > 9 ? label.slice(0, 8) + '\u2026' : label;
      inner += `\n  <text x="36" y="67" font-family="sans-serif" font-size="9" fill="${txtColor}" text-anchor="middle">${escapeXml(disp)}</text>`;
    }
  } else {
    // Keyboard graphic mode
    const rows = [
      { y: 12, count: 9, w: 5, h: 3, gap: 2, startX: 8 },
      { y: 17, count: 9, w: 5, h: 4, gap: 2, startX: 8 },
      { y: 23, count: 8, w: 5, h: 4, gap: 2, startX: 10 },
      { y: 29, count: 7, w: 5, h: 4, gap: 2, startX: 12 },
    ];
    let keySvg = '';
    for (const row of rows) {
      for (let i = 0; i < row.count; i++) {
        const kx = row.startX + i * (row.w + row.gap);
        keySvg += `<rect x="${kx}" y="${row.y}" width="${row.w}" height="${row.h}" rx="1" fill="#2a2d40"/>`;
      }
    }
    keySvg += `<rect x="16" y="35" width="32" height="4" rx="1" fill="#2a2d40"/>`;

    inner = `<rect x="5" y="8" width="62" height="34" rx="4" fill="#2e3048"/>
  ${keySvg}
  <rect x="14" y="46" width="44" height="4" rx="2" fill="${keyColor}" opacity="0.7"/>`;

    if (label) {
      const disp = label.length > 9 ? label.slice(0, 8) + '\u2026' : label;
      inner += `\n  <text x="36" y="62" font-family="sans-serif" font-size="9" fill="${txtColor}" text-anchor="middle">${escapeXml(disp)}</text>`;
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72">
  <rect width="72" height="72" fill="${bgColor}" rx="4"/>
  ${inner}
</svg>`;

  const b64 = Buffer.from(svg).toString('base64');
  send({ event: 'setTitle',  context, payload: { title: '', target: 0 } });
  send({ event: 'setImage',  context, payload: { image: 'data:image/svg+xml;base64,' + b64, target: 0 } });
}

/* ------------------------------------------------------------------ */
/*  Built-in icon loader                                               */
/* ------------------------------------------------------------------ */

function loadBuiltinIcons() {
  const imgDir = path.join(__dirname, 'images');
  try {
    const COLOR_NAMES = new Set(['blue','green','yellow','red','purple','pink','white','grey','orange']);
    return fs.readdirSync(imgDir)
      .filter(f => f.endsWith('.svg') && (f.startsWith('macro-') || COLOR_NAMES.has(f.split('-')[0])))
      .sort()
      .map(f => {
        const bare = f.replace(/\.svg$/, '');
        const name = bare.startsWith('macro-')
          ? bare.slice('macro-'.length)
          : bare.replace(/-macro-/, ' ');
        const data = fs.readFileSync(path.join(imgDir, f), 'utf8');
        const b64  = Buffer.from(data).toString('base64');
        return { name, dataUri: 'data:image/svg+xml;base64,' + b64 };
      });
  } catch (e) {
    log('loadBuiltinIcons error: ' + e.message);
    return [];
  }
}

/* ------------------------------------------------------------------ */
/*  Message handler                                                     */
/* ------------------------------------------------------------------ */

function handleMessage(msg) {
  const { event, context } = msg;

  switch (event) {
    case 'willAppear': {
      const settings = (msg.payload && msg.payload.settings) || {};
      if (settings.debugLog != null) { debugLog = !!settings.debugLog; }
      contexts[context] = { settings, running: false };
      renderButton(context);
      break;
    }

    case 'willDisappear':
      delete contexts[context];
      break;

    case 'didReceiveSettings': {
      const state = contexts[context];
      if (!state) break;
      state.settings = (msg.payload && msg.payload.settings) || {};
      if (state.settings.debugLog != null) { debugLog = !!state.settings.debugLog; }
      renderButton(context);
      break;
    }

    case 'keyDown':
      executeMacro(context);
      break;

    case 'sendToPlugin': {
      const payload = msg.payload || {};
      // PI test button: run macro without button press
      if (payload.type === 'testMacro') {
        const state = contexts[context];
        if (state) {
          state.settings = payload.settings || state.settings;
          executeMacro(context);
        }
      }
      if (payload.type === 'getBuiltinIcons') {
        const icons = loadBuiltinIcons();
        send({ event: 'sendToPropertyInspector', context, payload: { type: 'builtinIcons', icons } });
      }
      break;
    }
  }
}

/* ------------------------------------------------------------------ */
/*  Connection                                                          */
/* ------------------------------------------------------------------ */

function connect(port, uuid, registerEvent) {
  log(`[WS] connecting ws://127.0.0.1:${port}`);
  socket = new WS('ws://127.0.0.1:' + port);

  socket.addEventListener('open', () => {
    log('[WS] connected');
    send({ event: registerEvent, uuid });
  });

  socket.addEventListener('message', (ev) => {
    let raw = ev.data;
    if (typeof raw !== 'string') raw = raw.toString();
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { log('[WS<-] parse error: ' + e.message); return; }
    handleMessage(msg);
  });

  socket.addEventListener('error',  (e) => log('[WS] error: ' + (e.message || String(e))));
  socket.addEventListener('close',  () => { log('[WS] disconnected'); if (typeof process !== 'undefined') process.exit(0); });
}

function send(obj) {
  if (socket && socket.readyState === 1) socket.send(JSON.stringify(obj));
}

/* ------------------------------------------------------------------ */
/*  Entry point                                                         */
/* ------------------------------------------------------------------ */

if (typeof process !== 'undefined' && process.argv && process.argv.length > 2) {
  const argv = process.argv.slice(2);
  const p = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^-+/, '');
    const val = argv[i + 1];
    if (val !== undefined && !val.startsWith('-')) { p[key] = val; i++; }
  }
  log(`[init] platform:${process.platform} port:${p.port} uuid:${(p.pluginUUID || '').slice(0, 8)}`);
  if (p.port && WS) connect(p.port, p.pluginUUID || '', p.registerEvent || 'registerPlugin');
  else log('[init] missing port or WS module — not connecting');
}
