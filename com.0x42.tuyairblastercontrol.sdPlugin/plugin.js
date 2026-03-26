'use strict';

const path      = require('path');
const { spawn } = require('child_process');

const IR_PY       = path.join(__dirname, 'ir.py');
const DISCOVER_PY = path.join(__dirname, 'discover.py');
const PYTHON      = process.platform === 'win32' ? 'python' : 'python3';

const fs     = require('fs');
const LOG_DIR  = path.join(__dirname, 'log');
const LOG_FILE = path.join(LOG_DIR, 'debug.log');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

let debugLog = false;

/* ------------------------------------------------------------------ */
/*  WebSocket setup                                                     */
/* ------------------------------------------------------------------ */

let WS     = null;
let socket = null;

try {
  const wsModule = require('ws');
  WS = wsModule.WebSocket || wsModule;
} catch (_) {}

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

// context → { settings, busy, sequenceIndex, infoTimer, dialTimer }
const contexts = {};

/* ------------------------------------------------------------------ */
/*  Sequence helpers                                                    */
/* ------------------------------------------------------------------ */

function parseSequence(settings) {
  return (settings.key_sequence || '')
    .split(',')
    .map(s => s.trim().replace(/^["']+|["']+$/g, ''))
    .filter(Boolean);
}

/* ------------------------------------------------------------------ */
/*  IR command                                                          */
/* ------------------------------------------------------------------ */

function runIR(settings, keyId) {
  return new Promise((resolve) => {
    const { region, access_id, access_secret, device_id, remote_id } = settings;
    log(`[runIR] region=${region} device=${device_id} remote=${remote_id} key=${keyId}`);
    const args = [IR_PY, 'send', region, access_id, access_secret, device_id, remote_id, keyId];
    const apiVer = (settings.api_version || '').trim();
    if (apiVer) args.push(apiVer);
    if (settings.debugLog) args.push('--debug');
    log(`[runIR] spawn: ${PYTHON} ${args.slice(0, 2).concat(['...credentials...', device_id, remote_id, keyId, ...(apiVer ? [apiVer] : [])]).join(' ')}`);
    const child = spawn(PYTHON, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: false });
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => {
      log(`[runIR] exit code: ${code}`);
      if (out.trim()) log(`[runIR] stdout: ${out.trim()}`);
      if (err.trim()) log(`[runIR] stderr: ${err.trim()}`);
      let parsed;
      try   { parsed = JSON.parse(out.trim()); }
      catch { parsed = { ok: false, error: err.trim() || out.trim() || `exit ${code}` }; }
      log(`[runIR] result: ${JSON.stringify(parsed)}`);
      resolve(parsed);
    });
    child.on('error', (e) => {
      log(`[runIR] spawn error: ${e.message}`);
      resolve({ ok: false, error: e.message });
    });
  });
}

function settingsReady(s) {
  if (!s) { log('settingsReady: no settings'); return false; }
  const missing = ['region','access_id','access_secret','device_id','remote_id']
    .filter(k => !s[k]);
  if (missing.length) { log('settingsReady: missing ' + missing.join(', ')); return false; }
  return true;
}

/* ------------------------------------------------------------------ */
/*  Display — normal                                                    */
/* ------------------------------------------------------------------ */

function renderIR(context, status) {
  const state = contexts[context];
  if (!state) return;

  send({ event: 'setTitle', context, payload: { title: '', target: 0 } });

  const t     = getTheme(state.settings && state.settings.theme);
  const bg    = '#0f0f19';
  const text  = t.primary;
  const label = '#888888';

  const keys = parseSequence(state.settings);
  let center;
  if (keys.length > 0) {
    const key = keys[state.sequenceIndex % keys.length];
    center = key.length > 8 ? key.slice(0, 7) + '\u2026' : key;
  } else {
    center = 'IR';
  }

  let sublabel = '';
  if (keys.length > 1) {
    sublabel = `${(state.sequenceIndex % keys.length) + 1} / ${keys.length}`;
  }

  const fontSize   = center.length > 6 ? 14 : 22;
  const sending    = status === 'sending';
  const fontWeight = sending ? 'bold' : 'normal';
  const glowFilter = sending ? `
  <defs>
    <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="blur"/>
      <feFlood flood-color="#FFEE44" result="color"/>
      <feComposite in="color" in2="blur" operator="in" result="glow"/>
      <feMerge><feMergeNode in="glow"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>` : '';
  const filterAttr = sending ? ' filter="url(#glow)"' : '';

  const showLabel = state.settings.showLabel !== false;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72">
  ${glowFilter}
  <rect width="72" height="72" fill="${bg}" rx="4"/>
  ${showLabel ? `<text x="36" y="14" font-family="sans-serif" font-size="9" font-weight="bold" fill="${label}" text-anchor="middle">${escapeXml((state.settings.label_text || '').trim() || 'IR CONTROL')}</text>` : ''}
  <text x="36" y="${sublabel ? (showLabel ? 38 : 34) : (showLabel ? 44 : 40)}" font-family="sans-serif" font-size="${fontSize}" font-weight="${fontWeight}" fill="${text}" text-anchor="middle"${filterAttr}>${center}</text>
  ${sublabel ? `<text x="36" y="${showLabel ? 58 : 54}" font-family="sans-serif" font-size="10" fill="${label}" text-anchor="middle">${sublabel}</text>` : ''}
</svg>`;

  const b64 = Buffer.from(svg).toString('base64');
  send({
    event: 'setImage',
    context,
    payload: { image: 'data:image/svg+xml;base64,' + b64, target: 0 },
  });
}

/* ------------------------------------------------------------------ */
/*  Display — info popup                                                */
/* ------------------------------------------------------------------ */

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function truncate(str, max) {
  return str.length > max ? str.slice(0, max - 1) + '\u2026' : str;
}

function renderInfo(context) {
  const state = contexts[context];
  if (!state) return;

  const s       = state.settings;
  const remote  = truncate(s.remote_id || '—', 14);
  const keys    = parseSequence(s);
  const current = state.sequenceIndex % (keys.length || 1);

  // Build key lines — max 6 visible, highlight current
  const MAX_KEYS = 6;
  const keyLines = keys.slice(0, MAX_KEYS).map((k, i) => {
    const label   = truncate(k, 12);
    const color   = i === current ? '#66FF88' : '#aaaaaa';
    const weight  = i === current ? 'bold' : 'normal';
    const y       = 38 + i * 9;
    return `<text x="4" y="${y}" font-family="monospace" font-size="7" font-weight="${weight}" fill="${color}">${i + 1}. ${escapeXml(label)}</text>`;
  });

  if (keys.length > MAX_KEYS) {
    keyLines.push(`<text x="4" y="${38 + MAX_KEYS * 9}" font-family="sans-serif" font-size="7" fill="#555">+${keys.length - MAX_KEYS} more…</text>`);
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72">
  <rect width="72" height="72" fill="#0d0d1a" rx="4"/>
  <rect x="0" y="0" width="72" height="14" fill="#1a1a2e" rx="4"/>
  <text x="36" y="10" font-family="sans-serif" font-size="8" font-weight="bold" fill="#66AAFF" text-anchor="middle">REMOTE INFO</text>
  <line x1="2" y1="15" x2="70" y2="15" stroke="#2a2a3a" stroke-width="1"/>
  <text x="4" y="24" font-family="sans-serif" font-size="7" fill="#555">remote</text>
  <text x="4" y="33" font-family="monospace" font-size="7" fill="#FFAA44">${escapeXml(remote)}</text>
  <line x1="2" y1="36" x2="70" y2="36" stroke="#2a2a3a" stroke-width="1"/>
  ${keyLines.join('\n  ')}
  ${keys.length === 0 ? '<text x="4" y="48" font-family="sans-serif" font-size="7" fill="#555">no keys configured</text>' : ''}
</svg>`;

  send({ event: 'setTitle', context, payload: { title: '', target: 0 } });
  const b64 = Buffer.from(svg).toString('base64');
  send({
    event: 'setImage',
    context,
    payload: { image: 'data:image/svg+xml;base64,' + b64, target: 0 },
  });
}

function showInfoPopup(context) {
  const state = contexts[context];
  if (!state) return;

  // Cancel any existing info timer
  if (state.infoTimer) { clearTimeout(state.infoTimer); state.infoTimer = null; }

  renderInfo(context);

  // Auto-dismiss after 5 seconds
  state.infoTimer = setTimeout(() => {
    state.infoTimer = null;
    renderIR(context, 'idle');
  }, 5000);
}

/* ------------------------------------------------------------------ */
/*  Discovery (called by property inspector via sendToPlugin)           */
/* ------------------------------------------------------------------ */

function runDiscover(args) {
  return new Promise((resolve) => {
    const debugArgs = debugLog ? ['--debug'] : [];
    log(`[discover] spawn: ${PYTHON} discover.py ${args.slice(0, 1).concat(['...']).join(' ')}`);
    const child = spawn(PYTHON, [DISCOVER_PY, ...args, ...debugArgs],
      { stdio: ['ignore', 'pipe', 'pipe'], shell: false });
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => {
      log(`[discover] exit code: ${code}`);
      if (err.trim()) log(`[discover] stderr: ${err.trim()}`);
      if (out.trim()) log(`[discover] stdout: ${out.trim()}`);
      try   { resolve(JSON.parse(out.trim())); }
      catch { resolve({ ok: false, error: err.trim() || out.trim() || 'parse error' }); }
    });
    child.on('error', (e) => { log(`[discover] spawn error: ${e.message}`); resolve({ ok: false, error: e.message }); });
  });
}

async function handleDiscoverDevices(context, payload) {
  const { region, access_id, access_secret } = payload;
  const result = await runDiscover([
    region, access_id, access_secret, '--json-devices',
  ]);
  sendToPI(context, { type: 'devices', ...result });
}

async function handleDiscoverRemotes(context, payload) {
  const { region, access_id, access_secret, device_id } = payload;
  const result = await runDiscover([
    region, access_id, access_secret, device_id, '--json-remotes',
  ]);
  sendToPI(context, { type: 'remotes', ...result });
}

async function handleDiscoverKeys(context, payload) {
  const { region, access_id, access_secret, device_id, remote_id } = payload;
  // remote_id must come before --json-keys so parse_args can find it
  const result = await runDiscover([
    region, access_id, access_secret, device_id, remote_id, '--json-keys',
  ]);
  sendToPI(context, { type: 'keys', ...result });
}

function sendToPI(context, payload) {
  send({ event: 'sendToPropertyInspector', context, payload });
}

/* ------------------------------------------------------------------ */
/*  Send action                                                         */
/* ------------------------------------------------------------------ */

async function sendIR(context, keyId) {
  const state = contexts[context];
  if (!state) return;
  if (!settingsReady(state.settings) || !keyId) {
    log('Skipping — settings incomplete or key blank');
    return;
  }

  // If busy, remember the latest key and send it when the current command finishes
  if (state.busy) {
    state.pendingKey = keyId;
    return;
  }

  // Dismiss info popup if showing
  if (state.infoTimer) { clearTimeout(state.infoTimer); state.infoTimer = null; }

  state.busy = true;
  state.pendingKey = null;
  renderIR(context, 'sending');
  const result = await runIR(state.settings, keyId);
  state.busy = false;
  if (state.flashTimer) { clearTimeout(state.flashTimer); state.flashTimer = null; }
  if (!result.ok) {
    log('IR error: ' + (result.error || 'unknown'));
    flashResult(context, false);
  } else {
    flashResult(context, true);
  }

  // Send the last key requested while we were busy
  if (state.pendingKey) {
    const next = state.pendingKey;
    state.pendingKey = null;
    sendIR(context, next);
  }
}

function flashResult(context, ok) {
  renderIR(context, ok ? 'ok' : 'err');
  setTimeout(() => renderIR(context, 'idle'), 500);
}

/* ------------------------------------------------------------------ */
/*  Message handler                                                     */
/* ------------------------------------------------------------------ */

function handleMessage(msg) {
  const { event, context } = msg;

  switch (event) {
    case 'willAppear': {
      const settings = (msg.payload && msg.payload.settings) || {};
      if (settings.debugLog != null) { debugLog = !!settings.debugLog; log('[debug] logging ' + (debugLog ? 'enabled' : 'disabled')); }
      log(`[willAppear] ctx:${(context || '').slice(0, 8)}`);
      contexts[context] = { settings, busy: false, sequenceIndex: 0, infoTimer: null, dialTimer: null, flashTimer: null, pendingKey: null };
      renderIR(context, 'idle');
      break;
    }

    case 'willDisappear': {
      const state = contexts[context];
      if (state && state.infoTimer)  clearTimeout(state.infoTimer);
      if (state && state.dialTimer)  clearTimeout(state.dialTimer);
      if (state && state.flashTimer) clearTimeout(state.flashTimer);
      delete contexts[context];
      break;
    }

    case 'didReceiveSettings': {
      const state = contexts[context];
      if (!state) break;
      const oldSeq = parseSequence(state.settings).join(',');
      state.settings = (msg.payload && msg.payload.settings) || {};
      if (state.settings.debugLog != null) { debugLog = !!state.settings.debugLog; log('[debug] logging ' + (debugLog ? 'enabled' : 'disabled')); }
      const newSeq = parseSequence(state.settings).join(',');
      if (oldSeq !== newSeq) state.sequenceIndex = 0;
      // Refresh info popup if currently showing
      if (state.infoTimer) {
        renderInfo(context);
      } else {
        renderIR(context, 'idle');
      }
      break;
    }

    case 'encoderRotate':
    case 'dialRotate': {
      const state = contexts[context];
      if (!state) break;
      if (state.flashTimer) { clearTimeout(state.flashTimer); state.flashTimer = null; renderIR(context, 'idle'); }

      const keys  = parseSequence(state.settings);
      const ticks = msg.payload.ticks || 1;

      if (keys.length > 0) {
        const dir = ticks > 0 ? 1 : -1;
        state.sequenceIndex = ((state.sequenceIndex + dir) % keys.length + keys.length) % keys.length;
        renderIR(context, 'idle');
        if (state.dialTimer) clearTimeout(state.dialTimer);
        state.dialTimer = setTimeout(() => {
          state.dialTimer = null;
          sendIR(context, keys[state.sequenceIndex]);
        }, 250);
      } else {
        log('No key sequence configured');
      }
      break;
    }

    case 'encoderPress':
    case 'dialDown': {
      const state = contexts[context];
      if (!state) break;
      const keys = parseSequence(state.settings);
      if (keys.length > 0) {
        sendIR(context, keys[state.sequenceIndex % keys.length]);
      }
      break;
    }

    case 'keyDown': {
      const state = contexts[context];
      if (!state) break;
      const keys = parseSequence(state.settings);
      if (keys.length > 0) {
        sendIR(context, keys[state.sequenceIndex % keys.length]);
      }
      break;
    }

    case 'sendToPlugin': {
      const payload = msg.payload || {};
      if (payload.type === 'discoverDevices') handleDiscoverDevices(context, payload);
      if (payload.type === 'discoverRemotes') handleDiscoverRemotes(context, payload);
      if (payload.type === 'discoverKeys')    handleDiscoverKeys(context, payload);
      break;
    }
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
/*  Logging                                                             */
/* ------------------------------------------------------------------ */

function log(msg) {
  console.log('[IRControl]', msg);
  if (!debugLog) return;
  try { fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${msg}\n`); } catch (_) {}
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
