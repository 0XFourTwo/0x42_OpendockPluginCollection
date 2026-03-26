'use strict';

const fs   = require('fs');
const path = require('path');

/* ---- Logging ---- */
const LOG_DIR  = path.join(__dirname, 'log');
const LOG_FILE = path.join(LOG_DIR, 'debug.log');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

let debugLog = false;
function log(msg) {
  console.log('[Stopwatch]', msg);
  if (!debugLog) return;
  try { fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${msg}\n`); } catch (_) {}
}

/* ---- Themes ---- */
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

/* ---- Helpers ---- */
function escapeXml(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ---- WebSocket ---- */
let WS = null;
try { const m = require('ws'); WS = m.WebSocket || m; } catch (_) {}
let socket = null;

function connect(port, pluginUUID, registerEvent) {
  if (!WS) { log('No WebSocket implementation available.'); return; }
  socket = new WS('ws://127.0.0.1:' + port);
  socket.addEventListener('open', () => { send({ event: registerEvent, uuid: pluginUUID }); });
  socket.addEventListener('message', (ev) => {
    let raw = ev.data;
    if (typeof raw !== 'string') raw = raw.toString();
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { return; }
    handleMessage(msg);
  });
  socket.addEventListener('error', (e) => log('ws error: ' + (e.message || String(e))));
  socket.addEventListener('close', () => {
    log('disconnected');
    if (typeof process !== 'undefined' && process.exit) process.exit(0);
  });
}

function send(obj) {
  if (socket && socket.readyState === 1) socket.send(JSON.stringify(obj));
}

/* ---- State ---- */
// context → { running, startTime, elapsed, timer, keyDownAt, settings }
const contexts = {};

/* ---- Time helpers ---- */
function getElapsed(state) {
  return state.running ? state.elapsed + (Date.now() - state.startTime) : state.elapsed;
}

function formatTime(ms, showTenths) {
  const tenths = Math.floor(ms / 100) % 10;
  const sec    = Math.floor(ms / 1000) % 60;
  const min    = Math.floor(ms / 60000) % 60;
  const hr     = Math.floor(ms / 3600000);
  let str = hr > 0
    ? `${hr}:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
    : `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  if (showTenths) str += `.${tenths}`;
  return str;
}

/* ---- Rendering ---- */
function renderStopwatch(context) {
  const state = contexts[context];
  if (!state) return;
  const s       = state.settings;
  const elapsed = getElapsed(state);
  const timeStr = formatTime(elapsed, s.show_tenths);
  const t = getTheme(s.theme); const color = t.primary;

  // Colour: bright=running, grey=paused, dark=zero
  const timeColor = state.running ? color : elapsed > 0 ? t.dim : t.sep;

  const lenBase = timeStr.length <= 5 ? 26 : timeStr.length <= 7 ? 21 : timeStr.length <= 8 ? 18 : 15;
  const tSize   = Math.max(10, Math.min(lenBase, Math.floor(62 / (timeStr.length * 0.55))));

  // Small play / pause indicator in top-right corner
  let indicator = '';
  if (state.running) {
    indicator = `<polygon points="59,5 67,10 59,15" fill="${color}"/>`;
  } else if (elapsed > 0) {
    indicator = `<rect x="59" y="5" width="3" height="10" rx="1" fill="${t.dim}"/>` +
                `<rect x="64" y="5" width="3" height="10" rx="1" fill="${t.dim}"/>`;
  }

  const showLabel = s.show_label !== false;
  const labelText = (s.label_text || '').trim() || 'STOPWATCH';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72">
  <rect width="72" height="72" fill="#0f0f19" rx="4"/>
  ${indicator}
  ${showLabel ? `<text x="36" y="11" font-family="sans-serif" font-size="8" font-weight="bold" fill="${t.dim}" text-anchor="middle">${escapeXml(labelText)}</text>` : ''}
  <text x="36" y="${Math.round((showLabel ? 40 : 38) + tSize * 0.36)}" font-family="sans-serif" font-size="${tSize}" font-weight="bold" fill="${timeColor}" text-anchor="middle">${escapeXml(timeStr)}</text>
</svg>`;

  const b64 = Buffer.from(svg).toString('base64');
  send({ event: 'setTitle', context, payload: { title: '', target: 0 } });
  send({ event: 'setImage', context, payload: { image: 'data:image/svg+xml;base64,' + b64, target: 0 } });
}

/* ---- Controls ---- */
const LONG_PRESS_MS = 700;

function doStart(context) {
  const state = contexts[context];
  if (!state || state.running) return;
  state.running   = true;
  state.startTime = Date.now();
  const ms        = state.settings.show_tenths ? 100 : 1000;
  state.timer     = setInterval(() => renderStopwatch(context), ms);
  renderStopwatch(context);
}

function doPause(context) {
  const state = contexts[context];
  if (!state || !state.running) return;
  clearInterval(state.timer);
  state.timer     = null;
  state.elapsed  += Date.now() - state.startTime;
  state.running   = false;
  state.startTime = null;
  renderStopwatch(context);
}

function doReset(context) {
  const state = contexts[context];
  if (!state) return;
  clearInterval(state.timer);
  state.timer     = null;
  state.running   = false;
  state.startTime = null;
  state.elapsed   = 0;
  renderStopwatch(context);
}

/* ---- Message handler ---- */
function handleMessage(msg) {
  const { event, context } = msg;

  switch (event) {
    case 'willAppear': {
      const s = msg.payload.settings || {};
      if (s.debugLog != null) debugLog = !!s.debugLog;
      contexts[context] = { running: false, startTime: null, elapsed: 0,
                            timer: null, keyDownAt: null, settings: s };
      renderStopwatch(context);
      break;
    }

    case 'willDisappear':
      if (contexts[context]) {
        clearInterval(contexts[context].timer);
      }
      delete contexts[context];
      break;

    case 'didReceiveSettings': {
      const s = msg.payload.settings || {};
      if (s.debugLog != null) debugLog = !!s.debugLog;
      if (contexts[context]) {
        const wasRunning = contexts[context].running;
        contexts[context].settings = s;
        if (wasRunning) {
          clearInterval(contexts[context].timer);
          const ms = s.show_tenths ? 100 : 1000;
          contexts[context].timer = setInterval(() => renderStopwatch(context), ms);
        }
        renderStopwatch(context);
      }
      break;
    }

    // Short press → toggle start/stop (act immediately on keyDown)
    // Long press → reset (detected on keyUp if held ≥ LONG_PRESS_MS)
    case 'keyDown': {
      const state = contexts[context];
      if (!state) break;
      state.keyDownAt = Date.now();
      if (state.running) doPause(context); else doStart(context);
      break;
    }

    case 'keyUp': {
      const state = contexts[context];
      if (!state) break;
      const held = state.keyDownAt ? (Date.now() - state.keyDownAt) : 0;
      state.keyDownAt = null;
      if (held >= LONG_PRESS_MS) doReset(context);
      // Short press: toggle already handled in keyDown
      break;
    }

    // Reset from property inspector button
    case 'sendToPlugin': {
      const payload = msg.payload || {};
      if (payload.action === 'reset' && contexts[context]) doReset(context);
      break;
    }
  }
}

/* ---- Entry points ---- */
if (typeof window !== 'undefined') {
  window.connectElgatoStreamDeckSocket = (port, pluginUUID, registerEvent) =>
    connect(port, pluginUUID, registerEvent);
}

if (typeof process !== 'undefined' && process.argv && process.argv.length > 2) {
  const argv = process.argv.slice(2);
  const p = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^-+/, '');
    const val = argv[i + 1];
    if (val !== undefined && !val.startsWith('-')) { p[key] = val; i++; }
  }
  if (p.port && WS) connect(p.port, p.pluginUUID || '', p.registerEvent || 'registerPlugin');
  else log('[init] missing port or WS');
}
