'use strict';

const path          = require('path');
const fs            = require('fs');
const { spawn }     = require('child_process');

const VOLUME_PY = path.join(__dirname, 'volume.py');
const PYTHON    = process.platform === 'win32' ? 'python' : 'python3';
const POLL_MS   = 2000;   // sync with external volume changes every 2 s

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
/*  Logging                                                             */
/* ------------------------------------------------------------------ */

const LOG_DIR  = path.join(__dirname, 'log');
const LOG_FILE = path.join(LOG_DIR, 'debug.log');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

let debugLog = false;

function log(msg) {
  console.log('[VolumeControl]', msg);
  if (!debugLog) return;
  try { fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${msg}\n`); } catch (_) {}
}

/* ------------------------------------------------------------------ */
/*  WebSocket setup                                                     */
/* ------------------------------------------------------------------ */

let WS     = null;
let socket = null;

try {
  const wsModule = require('ws');
  WS = wsModule.WebSocket || wsModule;
} catch (e) { log('[WS] failed to load ws module: ' + e.message); }

/* ------------------------------------------------------------------ */
/*  Per-context state                                                   */
/* ------------------------------------------------------------------ */

// context → { volume: number, muted: bool, target: string, pollTimer }
const contexts = {};

/* ------------------------------------------------------------------ */
/*  Volume subprocess                                                   */
/* ------------------------------------------------------------------ */

function runVolume(args) {
  log(`[PY spawn] ${PYTHON} ${[VOLUME_PY, ...args].join(' ')}`);
  return new Promise((resolve) => {
    const child = spawn(PYTHON, [VOLUME_PY, ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: process.platform === 'win32',
    });
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => {
      if (err.trim()) log(`[PY stderr] ${err.trim()}`);
      log(`[PY exit] ${code}`);
      resolve(out.trim());
    });
    child.on('error', (e) => { log(`[PY error] ${e.message}`); resolve(''); });
  });
}

async function readVolume(target) {
  try {
    const raw = await runVolume(['get', target]);
    return JSON.parse(raw);
  } catch (_) {
    return { volume: null, muted: null };
  }
}

/* ------------------------------------------------------------------ */
/*  Display                                                             */
/* ------------------------------------------------------------------ */

function renderVolume(context) {
  const state = contexts[context];
  if (!state) return;

  send({ event: 'setTitle', context, payload: { title: '', target: 0 } });

  const s         = state.settings || {};
  const t         = getTheme(s.theme);
  const showLabel = s.show_label !== false;
  const defLabel  = state.target === 'input' ? 'MIC' : 'VOLUME';
  const label     = (s.label_text || '').trim() || defLabel;

  let svg;
  if (state.muted) {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72">
  <rect width="72" height="72" fill="#190f0f" rx="4"/>
  ${showLabel ? `<text x="36" y="14" font-family="sans-serif" font-size="9" font-weight="bold" fill="${t.dim}" text-anchor="middle">${label}</text>` : ''}
  <text x="36" y="${showLabel ? 41 : 38}" font-family="sans-serif" font-size="18" font-weight="bold" fill="#FF5555" text-anchor="middle">MUTED</text>
  <text x="36" y="58" font-family="sans-serif" font-size="9" fill="${t.sep}" text-anchor="middle">press: unmute</text>
</svg>`;
  } else {
    const volStr = state.volume !== null ? state.volume + '%' : '\u2014';
    svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72">
  <rect width="72" height="72" fill="#0f0f19" rx="4"/>
  ${showLabel ? `<text x="36" y="14" font-family="sans-serif" font-size="9" font-weight="bold" fill="${t.dim}" text-anchor="middle">${label}</text>` : ''}
  <text x="36" y="${showLabel ? 41 : 38}" font-family="sans-serif" font-size="22" font-weight="bold" fill="${t.primary}" text-anchor="middle">${volStr}</text>
  <text x="36" y="58" font-family="sans-serif" font-size="9" fill="${t.sep}" text-anchor="middle">press: mute</text>
</svg>`;
  }

  const b64 = Buffer.from(svg).toString('base64');
  send({
    event: 'setImage',
    context,
    payload: { image: 'data:image/svg+xml;base64,' + b64, target: 0 },
  });
}

/* ------------------------------------------------------------------ */
/*  Volume control                                                      */
/* ------------------------------------------------------------------ */

async function startVolume(context, settings) {
  const target = (settings && settings.target) || 'output';
  if (contexts[context] && contexts[context].pollTimer) {
    clearInterval(contexts[context].pollTimer);
  }
  const { volume, muted } = await readVolume(target);
  contexts[context] = {
    volume:    volume !== null ? volume : 50,
    muted:     muted  !== null ? muted  : false,
    target,
    settings:  settings || {},
    pollTimer: null,
  };
  renderVolume(context);

  // Poll so external changes (keyboard, system tray) stay in sync
  contexts[context].pollTimer = setInterval(async () => {
    const state = contexts[context];
    if (!state) return;
    const { volume, muted } = await readVolume(state.target);
    if (volume === null && muted === null) return;
    const changed =
      (volume !== null && volume !== state.volume) ||
      (muted  !== null && muted  !== state.muted);
    if (volume !== null) state.volume = volume;
    if (muted  !== null) state.muted  = muted;
    if (changed) renderVolume(context);
  }, POLL_MS);
}

function stopVolume(context) {
  const state = contexts[context];
  if (state && state.pollTimer) clearInterval(state.pollTimer);
  delete contexts[context];
}

async function adjustVolume(context, ticks) {
  const state = contexts[context];
  if (!state) return;
  const direction = ticks > 0 ? 'up' : 'down';
  const count     = Math.abs(ticks);
  await runVolume([direction, String(count), state.target]);
  const { volume, muted } = await readVolume(state.target);
  if (volume !== null) state.volume = volume;
  if (muted  !== null) state.muted  = muted;
  renderVolume(context);
}

async function toggleMute(context) {
  const state = contexts[context];
  if (!state) return;
  await runVolume(['mute', state.target]);
  const { volume, muted } = await readVolume(state.target);
  if (volume !== null) state.volume = volume;
  // If readVolume failed (Windows), flip locally
  state.muted = muted !== null ? muted : !state.muted;
  renderVolume(context);
}

/* ------------------------------------------------------------------ */
/*  Message handler                                                     */
/* ------------------------------------------------------------------ */

function handleMessage(msg) {
  const { event, context } = msg;

  log(`[WS<-] ${event}${context ? ' ctx:' + context.slice(0, 8) : ''}`);

  switch (event) {
    case 'willAppear': {
      const s = msg.payload.settings || {};
      if (s.debugLog != null) { debugLog = !!s.debugLog; log('[debug] logging ' + (debugLog ? 'enabled' : 'disabled')); }
      log(`[willAppear] ctx:${(context || '').slice(0, 8)}`);
      startVolume(context, s);
      break;
    }

    case 'willDisappear':
      log(`[willDisappear] ctx:${(context || '').slice(0, 8)}`);
      stopVolume(context);
      break;

    case 'didReceiveSettings': {
      const state = contexts[context];
      const s = msg.payload.settings || {};
      if (s.debugLog != null) { debugLog = !!s.debugLog; log('[debug] logging ' + (debugLog ? 'enabled' : 'disabled')); }
      const newTarget = s.target || 'output';
      if (!state || state.target !== newTarget) {
        startVolume(context, s);
      } else {
        state.settings = s;
        renderVolume(context);
      }
      break;
    }

    case 'encoderRotate':
    case 'dialRotate':
      log(`[${event}] ctx:${(context || '').slice(0, 8)} ticks:${msg.payload.ticks || 1}`);
      if (contexts[context]) adjustVolume(context, msg.payload.ticks || 1);
      else log(`[${event}] no state for ctx:${(context || '').slice(0, 8)}`);
      break;

    case 'encoderPress':
    case 'dialDown':
    case 'keyDown':
      log(`[${event}] ctx:${(context || '').slice(0, 8)} toggling mute`);
      if (contexts[context]) toggleMute(context);
      else log(`[${event}] no state for ctx:${(context || '').slice(0, 8)}`);
      break;
  }
}

/* ------------------------------------------------------------------ */
/*  OpenDeck connection                                                 */
/* ------------------------------------------------------------------ */

function connect(port, pluginUUID, registerEvent) {
  log(`[WS] connecting ws://127.0.0.1:${port} uuid:${(pluginUUID || '').slice(0, 8)}`);
  socket = new WS('ws://127.0.0.1:' + port);

  socket.addEventListener('open', () => {
    log('[WS] connected');
    send({ event: registerEvent, uuid: pluginUUID });
  });

  socket.addEventListener('message', (ev) => {
    let raw = ev.data;
    if (typeof raw !== 'string') raw = raw.toString();
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { log('[WS<-] parse error: ' + e.message); return; }
    handleMessage(msg);
  });

  socket.addEventListener('error', (e) => log('[WS] error: ' + (e.message || String(e))));

  socket.addEventListener('close', () => {
    log('[WS] disconnected');
    if (typeof process !== 'undefined') process.exit(0);
  });
}

function send(obj) {
  if (socket && socket.readyState === 1) {
    log(`[WS->] ${obj.event}${obj.context ? ' ctx:' + obj.context.slice(0, 8) : ''}`);
    socket.send(JSON.stringify(obj));
  }
}

/* ------------------------------------------------------------------ */
/*  Entry point                                                         */
/* ------------------------------------------------------------------ */

if (typeof process !== 'undefined' && process.argv && process.argv.length > 2) {
  const argv = process.argv.slice(2);
  const p    = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^-+/, '');
    const val = argv[i + 1];
    if (val !== undefined && !val.startsWith('-')) { p[key] = val; i++; }
  }
  log(`[init] platform:${process.platform} port:${p.port} uuid:${(p.pluginUUID || '').slice(0, 8)}`);
  if (p.port && WS) connect(p.port, p.pluginUUID || '', p.registerEvent || 'registerPlugin');
  else log('[init] missing port or WS module — not connecting');
}
