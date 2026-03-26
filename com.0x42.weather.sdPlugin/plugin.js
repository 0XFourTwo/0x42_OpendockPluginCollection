'use strict';

const fs    = require('fs');
const path  = require('path');
const https = require('https');

/* ---- Logging ---- */
const LOG_DIR  = path.join(__dirname, 'log');
const LOG_FILE = path.join(LOG_DIR, 'debug.log');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

let debugLog = false;
function log(msg) {
  console.log('[Weather]', msg);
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
// context → { settings, timer, cities: [{ data, error }, ...] }
const contexts = {};

function freshCities() {
  return Array.from({ length: 5 }, () => ({ data: null, error: null }));
}

/* ---- Settings helpers ---- */
function getNumCities(s) {
  const n = parseInt(s.num_cities);
  if (n >= 1 && n <= 5) return n;
  // Fallback: count non-empty city fields (handles missing/stale num_cities)
  for (let i = 5; i >= 2; i--) {
    if ((s[`city${i}`] || '').trim()) return i;
  }
  return 1;
}

// City name for slot i (0-based). slot 0 uses legacy key `city` for back-compat.
function getCityName(s, i) {
  return (i === 0 ? (s.city1 || s.city) : s[`city${i + 1}`] || '').trim();
}

/* ---- Weather fetch ---- */
function fetchWeatherAPI(apiKey, city, units, callback) {
  let called = false;
  function done(err, data) {
    if (called) return;
    called = true;
    callback(err, data);
  }

  const q   = encodeURIComponent(city);
  const url = `https://api.openweathermap.org/data/2.5/weather?q=${q}&appid=${encodeURIComponent(apiKey)}&units=${units}`;
  const req = https.get(url, (res) => {
    let data = '';
    res.on('data', c => { data += c; });
    res.on('end', () => {
      try {
        const json = JSON.parse(data);
        if (json.cod && json.cod !== 200 && json.cod !== '200') {
          const cod = String(json.cod);
          const msg = cod === '401'
            ? 'Key not active yet (wait ~2h)'
            : String(json.message || cod);
          done(new Error(msg), null);
        }
        else
          done(null, json);
      } catch (e) { done(e, null); }
    });
  });
  req.on('error', err => done(err, null));
  req.setTimeout(10000, () => { req.destroy(); done(new Error('timeout'), null); });
}

/* ---- Colour by weather condition ---- */
function conditionColor(main, t) {
  switch ((main || '').toLowerCase()) {
    case 'clear':                                 return t.primary;
    case 'clouds':                                return t.dim;
    case 'rain': case 'drizzle':                  return t.primary;
    case 'thunderstorm':                          return t.dim;
    case 'snow':                                  return t.primary;
    case 'mist': case 'fog': case 'haze':         return t.sep;
    default:                                      return t.primary;
  }
}

/* ---- Rendering ---- */
function tempStr(data, units) {
  const temp = Math.round(data.main.temp);
  const unit = units === 'imperial' ? '\u00b0F' : units === 'standard' ? 'K' : '\u00b0C';
  return `${temp}${unit}`;
}

// Single-city full display
function renderSingle(context) {
  const state = contexts[context];
  if (!state) return;
  const s    = state.settings;
  const slot = state.cities[0];

  if (!getCityName(s, 0)) { renderStatus(context, 'SET UP', '#556677'); return; }
  if (slot.error)          { renderStatus(context, slot.error.slice(0, 7), '#CC4444'); return; }
  if (!slot.data)          { renderStatus(context, '...', '#445566'); return; }

  const t     = getTheme(s.theme);
  const d     = slot.data;
  const tStr  = tempStr(d, s.units);
  const cond  = (d.weather && d.weather[0]) ? d.weather[0].main : '';
  const city  = ((s.city1_label || '').trim() || d.name || getCityName(s, 0)).slice(0, 10);
  const color = conditionColor(cond, t);
  const condLabel = (d.weather && d.weather[0] ? d.weather[0].main : '').slice(0, 9);

  const tBase = tStr.length <= 4 ? 26 : tStr.length <= 5 ? 22 : 18;
  const tSize = Math.max(12, Math.min(tBase, Math.floor(62 / (tStr.length * 0.55))));

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72">
  <rect width="72" height="72" fill="#0f0f19" rx="4"/>
  <text x="36" y="12" font-family="sans-serif" font-size="9" fill="${t.sep}" text-anchor="middle">${escapeXml(city)}</text>
  <text x="36" y="${Math.round(38 + tSize * 0.36)}" font-family="sans-serif" font-size="${tSize}" font-weight="bold" fill="${color}" text-anchor="middle">${escapeXml(tStr)}</text>
  <text x="36" y="64" font-family="sans-serif" font-size="9" fill="${color}" text-anchor="middle" opacity="0.7">${escapeXml(condLabel)}</text>
</svg>`;

  pushImage(context, svg);
}

// Multi-city compact display
function renderMulti(context, n) {
  const state = contexts[context];
  if (!state) return;
  const s = state.settings;

  const t         = getTheme(s.theme);
  const PAD       = 4;
  const slotH     = (72 - PAD * 2) / n;
  const tBase     = n <= 2 ? 16 : n === 3 ? 13 : n === 4 ? 11 : 10;
  const lblSize   = n <= 3 ? 9 : 8;
  const svgParts  = [];

  for (let i = 0; i < n; i++) {
    const cityInput = getCityName(s, i);
    const slot      = state.cities[i];

    let tStr, color, lbl;
    if (!cityInput) {
      tStr  = '\u2014\u2014\u2014'; color = '#334455'; lbl = `City ${i + 1}`;
    } else if (slot.error) {
      tStr  = 'ERR'; color = '#CC4444';
      lbl   = ((s[`city${i + 1}_label`] || '').trim() || cityInput).slice(0, 7);
    } else if (!slot.data) {
      tStr  = '...'; color = '#445566';
      lbl   = ((s[`city${i + 1}_label`] || '').trim() || cityInput).slice(0, 7);
    } else {
      tStr  = tempStr(slot.data, s.units);
      color = conditionColor(slot.data.weather && slot.data.weather[0] ? slot.data.weather[0].main : '', t);
      lbl   = ((s[`city${i + 1}_label`] || '').trim() || slot.data.name || cityInput).slice(0, 7);
    }

    const maxByW = Math.floor(34 / (tStr.length * 0.55));
    const tSize  = Math.max(7, Math.min(tBase, maxByW));

    const midY  = PAD + slotH * i + slotH / 2;
    const baseY = Math.round(midY + tSize * 0.36);
    const lblY  = Math.round(midY + lblSize * 0.36);

    svgParts.push(
      `<text x="4" y="${lblY}" font-family="sans-serif" font-size="${lblSize}" fill="${t.sep}" text-anchor="start">${escapeXml(lbl)}</text>`,
      `<text x="68" y="${baseY}" font-family="sans-serif" font-size="${tSize}" font-weight="bold" fill="${color}" text-anchor="end">${escapeXml(tStr)}</text>`
    );

    if (i < n - 1) {
      const sepY = Math.round(PAD + slotH * (i + 1));
      svgParts.push(`<line x1="4" y1="${sepY}" x2="68" y2="${sepY}" stroke="${t.sep}" stroke-width="1"/>`);
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72">
  <rect width="72" height="72" fill="#0f0f19" rx="4"/>
  ${svgParts.join('\n  ')}
</svg>`;
  pushImage(context, svg);
}

function renderAll(context) {
  const state = contexts[context];
  if (!state) return;
  const n = getNumCities(state.settings);
  if (n > 1) renderMulti(context, n);
  else       renderSingle(context);
}

function renderStatus(context, text, color) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72">
  <rect width="72" height="72" fill="#0f0f19" rx="4"/>
  <text x="36" y="40" font-family="sans-serif" font-size="12" font-weight="bold" fill="${color}" text-anchor="middle">${escapeXml(text)}</text>
</svg>`;
  pushImage(context, svg);
}

function pushImage(context, svg) {
  const b64 = Buffer.from(svg).toString('base64');
  send({ event: 'setTitle', context, payload: { title: '', target: 0 } });
  send({ event: 'setImage', context, payload: { image: 'data:image/svg+xml;base64,' + b64, target: 0 } });
}

/* ---- Fetch all cities then render ---- */
function fetchAll(context) {
  const state = contexts[context];
  if (!state) return;
  const s = state.settings;
  const n = getNumCities(s);

  if (!s.api_key) { renderAll(context); return; }

  let fetching = false;

  for (let i = 0; i < n; i++) {
    const city = getCityName(s, i);
    if (!city) { state.cities[i] = { data: null, error: null }; continue; }

    fetching = true;
    const idx = i;
    fetchWeatherAPI(s.api_key, city, s.units || 'metric', (err, data) => {
      if (!contexts[context]) return;
      state.cities[idx] = err ? { data: null, error: err.message } : { data, error: null };
      renderAll(context); // render as each city arrives
    });
  }

  if (!fetching) renderAll(context);
}

function startTimer(context) {
  stopTimer(context);
  const state = contexts[context];
  if (!state) return;
  fetchAll(context);
  const ms = Math.max(1, (state.settings.refresh_minutes || 10)) * 60 * 1000;
  state.timer = setInterval(() => fetchAll(context), ms);
}

function stopTimer(context) {
  const state = contexts[context];
  if (state && state.timer) { clearInterval(state.timer); state.timer = null; }
}

/* ---- Message handler ---- */
function handleMessage(msg) {
  const { event, context } = msg;

  switch (event) {
    case 'willAppear': {
      const s = msg.payload.settings || {};
      if (s.debugLog != null) debugLog = !!s.debugLog;
      contexts[context] = { settings: s, timer: null, cities: freshCities() };
      startTimer(context);
      break;
    }

    case 'willDisappear':
      stopTimer(context);
      delete contexts[context];
      break;

    case 'didReceiveSettings': {
      const s = msg.payload.settings || {};
      if (s.debugLog != null) debugLog = !!s.debugLog;
      if (contexts[context]) {
        contexts[context].settings = s;
        contexts[context].cities   = freshCities();
        startTimer(context);
      }
      break;
    }

    case 'keyDown':
      fetchAll(context);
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
