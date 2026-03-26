'use strict';

const path      = require('path');
const fs        = require('fs');
const { spawn } = require('child_process');

const ACTION_PY = path.join(__dirname, 'action.py');
const PYTHON    = process.platform === 'win32' ? 'python' : 'python3';

const MODES = [
  { id: 'scroll',  label: 'SCROLL',   icon: '\u2195' },
  { id: 'hscroll', label: 'H.SCROLL', icon: '\u2194' },
  { id: 'zoom',    label: 'ZOOM',     icon: null     },
];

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

const SCROLL_STEPS_PER_TICK = 3;
const DEFAULT_MODE          = 0;
const DEFAULT_SCROLL_DIR    = 'down';
const DEFAULT_HSCROLL_DIR   = 'right';
const DEFAULT_ZOOM_DIR      = 'in';

/* ------------------------------------------------------------------ */
/*  Logging                                                             */
/* ------------------------------------------------------------------ */

const LOG_DIR  = path.join(__dirname, 'log');
const LOG_FILE = path.join(LOG_DIR, 'debug.log');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

let debugLog = false;

function log(msg) {
  console.log('[DialActions]', msg);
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

const contexts = {};

/* ------------------------------------------------------------------ */
/*  Python actions                                                      */
/* ------------------------------------------------------------------ */

function runAction(args) {
  log(`[PY spawn] ${PYTHON} ${[ACTION_PY, ...args].join(' ')}`);
  const child = spawn(PYTHON, [ACTION_PY, ...args], {
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32',
  });
  let out = '', err = '';
  child.stdout.on('data', d => { out += d; });
  child.stderr.on('data', d => { err += d; });
  child.on('close', code => {
    if (out.trim()) log(`[PY stdout] ${out.trim()}`);
    if (err.trim()) log(`[PY stderr] ${err.trim()}`);
    log(`[PY exit] ${code}`);
  });
  child.on('error', e => log(`[PY error] ${e.message}`));
}

function doScroll(ticks, scrollDir) {
  const forward   = scrollDir === 'down' ? 'down' : 'up';
  const backward  = scrollDir === 'down' ? 'up'   : 'down';
  const direction = ticks > 0 ? forward : backward;
  const count     = Math.abs(ticks) * SCROLL_STEPS_PER_TICK;
  runAction(['scroll', direction, String(count)]);
}

function doHScroll(ticks, hscrollDir) {
  const forward   = hscrollDir === 'right' ? 'right' : 'left';
  const backward  = hscrollDir === 'right' ? 'left'  : 'right';
  const direction = ticks > 0 ? forward : backward;
  const count     = Math.abs(ticks) * SCROLL_STEPS_PER_TICK;
  runAction(['hscroll', direction, String(count)]);
}

function doZoom(ticks, zoomDir) {
  const forward   = zoomDir === 'in' ? 'in'  : 'out';
  const backward  = zoomDir === 'in' ? 'out' : 'in';
  const direction = ticks > 0 ? forward : backward;
  const count     = Math.abs(ticks);
  runAction(['zoom', direction, String(count)]);
}

/* ------------------------------------------------------------------ */
/*  Display                                                             */
/* ------------------------------------------------------------------ */

function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderMode(context) {
  const state = contexts[context];
  if (!state) return;
  const mode      = MODES[state.modeIndex];
  const t = getTheme(state.theme);
  const color = t.primary;
  const showLabel = state.showLabel !== false;
  const showHint  = state.showHint  !== false;
  const labelText = (state.labelText || '').trim() || mode.label;

  // Vertical centering: available band is [topEdge, bottomEdge]
  const topEdge    = showLabel ? 22 : 4;
  const bottomEdge = showHint  ? 56 : 72;
  const midY       = (topEdge + bottomEdge) / 2;

  // Text icon baseline sits ~10px above visual center for font-size 28
  const iconY      = Math.round(midY + 10);

  // Magnifying glass (zoom mode): circle + handle centred at midY
  const mgCx = 34, mgCy = Math.round(midY - 2), mgR = 10;
  const hx1 = Math.round(mgCx + mgR * 0.707), hy1 = Math.round(mgCy + mgR * 0.707);
  const hx2 = hx1 + 7, hy2 = hy1 + 7;
  const magGlass = `<circle cx="${mgCx}" cy="${mgCy}" r="${mgR}" fill="none" stroke="${color}" stroke-width="3"/>
    <line x1="${hx1}" y1="${hy1}" x2="${hx2}" y2="${hy2}" stroke="${color}" stroke-width="3" stroke-linecap="round"/>`;

  const iconSvg = mode.icon
    ? `<text x="36" y="${iconY}" font-family="sans-serif" font-size="28" fill="${color}" text-anchor="middle">${mode.icon}</text>`
    : magGlass;

  send({ event: 'setTitle', context, payload: { title: '', target: 0 } });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72">
    <rect width="72" height="72" fill="#0f0f19" rx="4"/>
    ${showLabel ? `<text x="36" y="15" font-family="sans-serif" font-size="11" font-weight="bold" fill="${color}" text-anchor="middle">${escapeXml(labelText)}</text>` : ''}
    ${iconSvg}
    ${showHint ? `<text x="36" y="65" font-family="sans-serif" font-size="9" fill="${t.sep}" text-anchor="middle">press: switch mode</text>` : ''}
  </svg>`;
  const b64 = Buffer.from(svg).toString('base64');
  send({ event: 'setImage', context, payload: { image: 'data:image/svg+xml;base64,' + b64, target: 0 } });
}

/* ------------------------------------------------------------------ */
/*  Message handler                                                     */
/* ------------------------------------------------------------------ */

function handleMessage(msg) {
  const { event, context } = msg;

  switch (event) {
    case 'willAppear': {
      const s = msg.payload.settings || {};
      if (s.debugLog != null) { debugLog = !!s.debugLog; log('[debug] logging ' + (debugLog ? 'enabled' : 'disabled')); }
      log(`[willAppear] ctx:${(context || '').slice(0, 8)}`);
      const defaultMode = s.defaultMode != null ? s.defaultMode : DEFAULT_MODE;
      contexts[context] = {
        modeIndex:   Math.min(s.modeIndex != null ? s.modeIndex : defaultMode, MODES.length - 1),
        defaultMode: defaultMode,
        scrollDir:   s.scrollDir  || DEFAULT_SCROLL_DIR,
        hscrollDir:  s.hscrollDir || DEFAULT_HSCROLL_DIR,
        zoomDir:     s.zoomDir    || DEFAULT_ZOOM_DIR,
        showLabel:   s.show_label !== false,
        showHint:    s.show_hint  !== false,
        labelText:   s.label_text || '',
        debugLog:    !!s.debugLog,
        theme:       s.theme || DEFAULT_THEME,
      };
      renderMode(context);
      break;
    }

    case 'willDisappear':
      log(`[willDisappear] ctx:${(context || '').slice(0, 8)}`);
      delete contexts[context];
      break;

    case 'encoderRotate':
    case 'dialRotate': {
      const state = contexts[context];
      if (!state) { log(`[${event}] no state for ctx:${(context || '').slice(0, 8)}`); break; }
      const ticks = msg.payload.ticks || 1;
      log(`[${event}] ctx:${(context || '').slice(0, 8)} ticks:${ticks} mode:${MODES[state.modeIndex].id}`);
      if      (MODES[state.modeIndex].id === 'scroll')  doScroll(ticks, state.scrollDir);
      else if (MODES[state.modeIndex].id === 'hscroll') doHScroll(ticks, state.hscrollDir);
      else if (MODES[state.modeIndex].id === 'zoom')    doZoom(ticks, state.zoomDir);
      break;
    }

    case 'encoderPress':
    case 'dialDown':
    case 'keyDown': {
      const state = contexts[context];
      if (!state) { log(`[${event}] no state for ctx:${(context || '').slice(0, 8)}`); break; }
      log(`[${event}] ctx:${(context || '').slice(0, 8)} cycling mode`);
      state.modeIndex = (state.modeIndex + 1) % MODES.length;
      send({ event: 'setSettings', context, payload: {
        modeIndex:   state.modeIndex,
        defaultMode: state.defaultMode,
        scrollDir:   state.scrollDir,
        hscrollDir:  state.hscrollDir,
        zoomDir:     state.zoomDir,
        show_label:  state.showLabel,
        show_hint:   state.showHint,
        label_text:  state.labelText,
        debugLog:    state.debugLog,
        theme:       state.theme,
      } });
      renderMode(context);
      break;
    }

    case 'didReceiveSettings': {
      const state = contexts[context];
      if (!state) break;
      const s = msg.payload.settings || {};
      if (s.debugLog != null) { debugLog = !!s.debugLog; log('[debug] logging ' + (debugLog ? 'enabled' : 'disabled')); state.debugLog = !!s.debugLog; }
      if (s.modeIndex  != null) state.modeIndex  = Math.min(s.modeIndex, MODES.length - 1);
      if (s.scrollDir)           state.scrollDir  = s.scrollDir;
      if (s.hscrollDir)          state.hscrollDir = s.hscrollDir;
      if (s.zoomDir)             state.zoomDir    = s.zoomDir;
      if (s.defaultMode != null) { state.defaultMode = s.defaultMode; if (s.modeIndex == null) state.modeIndex = Math.min(s.defaultMode, MODES.length - 1); }
      state.showLabel = s.show_label !== false;
      state.showHint  = s.show_hint  !== false;
      state.labelText = s.label_text || '';
      if (s.theme) state.theme = s.theme;
      renderMode(context);
      break;
    }
  }
}

/* ------------------------------------------------------------------ */
/*  Connection                                                          */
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
    log(`[WS<-] ${msg.event}${msg.context ? ' ctx:' + msg.context.slice(0, 8) : ''}`);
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
