'use strict';

const fs    = require('fs');
const path  = require('path');
const dgram = require('dgram');

/* ---- Logging ---- */
const LOG_DIR  = path.join(__dirname, 'log');
const LOG_FILE = path.join(LOG_DIR, 'debug.log');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

let debugLog = false;
function log(msg) {
  console.log('[WoL]', msg);
  if (!debugLog) return;
  try { fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${msg}\n`); } catch (_) {}
}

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
// context → { settings, feedbackTimer }
const contexts = {};

/* ---- Magic packet ---- */
function buildMagicPacket(mac) {
  const hex = mac.replace(/[:\-\.]/g, '');
  if (hex.length !== 12) throw new Error(`Invalid MAC: "${mac}"`);
  const macBytes = Buffer.from(hex, 'hex');
  const packet   = Buffer.alloc(102);
  for (let i = 0;  i < 6;  i++) packet[i] = 0xFF;
  for (let i = 0;  i < 16; i++) macBytes.copy(packet, 6 + i * 6);
  return packet;
}

function sendWoL(mac, broadcast, port, callback) {
  let packet;
  try { packet = buildMagicPacket(mac); }
  catch (e) { callback(e); return; }

  const client = dgram.createSocket('udp4');
  client.once('error', err => { try { client.close(); } catch (_) {} callback(err); });
  client.bind(() => {
    client.setBroadcast(true);
    client.send(packet, 0, packet.length, port, broadcast, err => {
      try { client.close(); } catch (_) {}
      callback(err || null);
    });
  });
}

/* ---- Get enabled hosts from settings ---- */
function getHosts(s) {
  const hosts = [];
  for (let i = 1; i <= 10; i++) {
    if (s[`host${i}_enabled`] && s[`host${i}_mac`]) {
      hosts.push({
        name:      s[`host${i}_name`]      || `Host ${i}`,
        mac:       s[`host${i}_mac`],
        broadcast: s[`host${i}_broadcast`] || '255.255.255.255',
        port:      parseInt(s[`host${i}_port`], 10) || 9,
      });
    }
  }
  return hosts;
}

/* ---- Rendering ---- */
function renderIdle(context) {
  const state = contexts[context];
  if (!state) return;
  const s     = state.settings;
  const hosts = getHosts(s);
  const t         = getTheme(s.theme); const color = t.primary;
  const label     = (s.label || 'Wake').slice(0, 8);
  const showLabel = s.show_label !== false;
  const count     = hosts.length;

  const countStr = count === 0 ? 'no hosts' : count === 1 ? '1 host' : `${count} hosts`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72">
  <rect width="72" height="72" fill="#0f0f19" rx="4"/>
  ${showLabel ? `<text x="36" y="28" font-family="sans-serif" font-size="14" font-weight="bold" fill="${color}" text-anchor="middle">${escapeXml(label)}</text>` : ''}
  <text x="36" y="${showLabel ? 46 : 40}" font-family="sans-serif" font-size="10" font-weight="normal" fill="${count > 0 ? t.dim : '#443333'}" text-anchor="middle">${escapeXml(countStr)}</text>
</svg>`;

  const b64 = Buffer.from(svg).toString('base64');
  send({ event: 'setTitle', context, payload: { title: '', target: 0 } });
  send({ event: 'setImage', context, payload: { image: 'data:image/svg+xml;base64,' + b64, target: 0 } });
}

function renderFeedback(context, ok, errorText) {
  const state = contexts[context];
  if (!state) return;
  const color = ok ? '#44DD88' : '#DD4444';
  const text  = ok ? 'SENT \u2713' : (errorText || 'ERROR').slice(0, 7);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72">
  <rect width="72" height="72" fill="#0f0f19" rx="4"/>
  <text x="36" y="40" font-family="sans-serif" font-size="14" font-weight="bold" fill="${color}" text-anchor="middle">${escapeXml(text)}</text>
</svg>`;

  const b64 = Buffer.from(svg).toString('base64');
  send({ event: 'setTitle', context, payload: { title: '', target: 0 } });
  send({ event: 'setImage', context, payload: { image: 'data:image/svg+xml;base64,' + b64, target: 0 } });

  // Return to idle after 2 seconds
  if (state.feedbackTimer) clearTimeout(state.feedbackTimer);
  state.feedbackTimer = setTimeout(() => {
    state.feedbackTimer = null;
    renderIdle(context);
  }, 2000);
}

/* ---- Send to all hosts ---- */
function wakeAll(context) {
  const state = contexts[context];
  if (!state) return;
  const hosts = getHosts(state.settings);

  if (hosts.length === 0) {
    renderFeedback(context, false, 'NO HOST');
    return;
  }

  let pending = hosts.length;
  let anyError = null;

  hosts.forEach(h => {
    log(`sending WoL to ${h.name} (${h.mac}) → ${h.broadcast}:${h.port}`);
    sendWoL(h.mac, h.broadcast, h.port, (err) => {
      if (err) {
        log(`error for ${h.name}: ${err.message}`);
        anyError = err.message;
      }
      if (--pending === 0) {
        renderFeedback(context, !anyError, anyError);
      }
    });
  });
}

/* ---- Message handler ---- */
function handleMessage(msg) {
  const { event, context } = msg;

  switch (event) {
    case 'willAppear': {
      const s = msg.payload.settings || {};
      if (s.debugLog != null) debugLog = !!s.debugLog;
      contexts[context] = { settings: s, feedbackTimer: null };
      renderIdle(context);
      break;
    }

    case 'willDisappear':
      if (contexts[context] && contexts[context].feedbackTimer)
        clearTimeout(contexts[context].feedbackTimer);
      delete contexts[context];
      break;

    case 'didReceiveSettings': {
      const s = msg.payload.settings || {};
      if (s.debugLog != null) debugLog = !!s.debugLog;
      if (contexts[context]) {
        contexts[context].settings = s;
        renderIdle(context);
      }
      break;
    }

    case 'keyDown':
      wakeAll(context);
      break;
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
