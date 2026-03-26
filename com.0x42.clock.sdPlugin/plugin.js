'use strict';

const fs   = require('fs');
const path = require('path');

/* ---- Logging ---- */
const LOG_DIR  = path.join(__dirname, 'log');
const LOG_FILE = path.join(LOG_DIR, 'debug.log');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

let debugLog = false;
function log(msg) {
  console.log('[DateTime]', msg);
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
  log(`connecting ws://127.0.0.1:${port}`);
  socket = new WS('ws://127.0.0.1:' + port);
  socket.addEventListener('open', () => {
    log(`connected — registering as ${pluginUUID || '(no uuid)'}`);
    send({ event: registerEvent, uuid: pluginUUID });
  });
  socket.addEventListener('message', (ev) => {
    let raw = ev.data;
    if (typeof raw !== 'string') raw = raw.toString();
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { log('parse error: ' + e.message); return; }
    handleMessage(msg);
  });
  socket.addEventListener('error', (e) => log('ws error: ' + (e.message || String(e))));
  socket.addEventListener('close', () => {
    log('disconnected');
    if (typeof process !== 'undefined' && typeof process.exit === 'function') process.exit(0);
  });
}

function send(obj) {
  if (socket && socket.readyState === 1) socket.send(JSON.stringify(obj));
}

/* ---- State ---- */
const contexts = {}; // context → { settings, timer }

/* ---- Date/Time data ---- */
const DAY_SHORT  = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_LONG   = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON_SHORT  = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MON_LONG   = ['January', 'February', 'March', 'April', 'May', 'June',
                    'July', 'August', 'September', 'October', 'November', 'December'];

/* ---- Timezone helper ---- */
function getTimeInZone(tz) {
  if (!tz) return new Date();
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hour12: false,
    }).formatToParts(new Date()).reduce((acc, p) => {
      if (p.type !== 'literal') acc[p.type] = parseInt(p.value, 10);
      return acc;
    }, {});
    return new Date(parts.year, parts.month - 1, parts.day,
                    parts.hour % 24, parts.minute, parts.second);
  } catch (e) {
    log('Invalid timezone "' + tz + '": ' + e.message);
    return new Date();
  }
}

/* ---- Rendering ---- */
function renderClock(context) {
  const state = contexts[context];
  if (!state) return;
  const s     = state.settings;
  const t = getTheme(s.theme); const color = t.primary;
  const numTz  = parseInt(s.num_timezones) || 1;
  if (numTz > 1) { renderMultiTz(context, numTz); return; }

  const now = getTimeInZone(s.timezone || null);

  const lines = []; // { text, size, bold, dimmed }

  // Time
  if (s.show_time !== false) {
    const h24 = now.getHours();
    const h   = (s.format_24h === false) ? (h24 % 12 || 12) : h24;
    const m   = now.getMinutes();
    const sec = now.getSeconds();

    const parts = [];
    if (s.show_hours   !== false) parts.push(String(h).padStart(2, '0'));
    if (s.show_minutes !== false) parts.push(String(m).padStart(2, '0'));
    if (s.show_seconds)           parts.push(String(sec).padStart(2, '0'));

    let timeStr = parts.join(':');
    if (s.format_24h === false && timeStr) timeStr += (h24 < 12 ? ' AM' : ' PM');

    if (timeStr) lines.push({ text: timeStr, size: 0, bold: true, isTime: true });
  }

  // Date + optional day of week (always at the bottom)
  if (s.show_date !== false || s.show_day_of_week) {
    const day   = now.getDate();
    const month = now.getMonth();
    const year  = now.getFullYear();

    const mFmt = s.month_format || 'short';
    const monthStr = mFmt === 'long'   ? MON_LONG[month]
                   : mFmt === 'number' ? String(month + 1).padStart(2, '0')
                   : MON_SHORT[month];

    const parts = [];
    if (s.show_day_of_week) {
      parts.push((s.dow_format === 'long') ? DAY_LONG[now.getDay()] : DAY_SHORT[now.getDay()]);
    }
    if (s.show_date !== false) {
      const fmt = s.date_format || 'DMY';
      if (fmt === 'DMY') {
        if (s.show_day   !== false) parts.push(String(day).padStart(2, '0'));
        if (s.show_month !== false) parts.push(monthStr);
        if (s.show_year)            parts.push(String(year));
      } else if (fmt === 'MDY') {
        if (s.show_month !== false) parts.push(monthStr);
        if (s.show_day   !== false) parts.push(String(day).padStart(2, '0'));
        if (s.show_year)            parts.push(String(year));
      } else { // YMD
        if (s.show_year)            parts.push(String(year));
        if (s.show_month !== false) parts.push(monthStr);
        if (s.show_day   !== false) parts.push(String(day).padStart(2, '0'));
      }
    }

    const dateStr = parts.join(' ');
    if (dateStr) lines.push({ text: dateStr, size: 11, bold: false });
  }

  // Custom label
  if (s.show_label && s.label_text) {
    const lbl = (s.label_text.length > 10) ? s.label_text.slice(0, 9) + '\u2026' : s.label_text;
    lines.push({ text: lbl, size: 8, bold: false, dimmed: true });
  }

  // Empty state
  if (!lines.length) {
    const blank = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72"><rect width="72" height="72" fill="#0f0f19" rx="4"/></svg>';
    send({ event: 'setTitle', context, payload: { title: '', target: 0 } });
    send({ event: 'setImage', context, payload: { image: 'data:image/svg+xml;base64,' + Buffer.from(blank).toString('base64'), target: 0 } });
    return;
  }

  // Scale time element based on line count, then cap by text length
  // so long strings like "HH:MM:SS" or "HH:MM AM" don't overflow the button.
  for (const l of lines) {
    if (l.isTime) {
      const base = lines.length === 1 ? 26
                 : lines.length === 2 ? 22
                 : lines.length === 3 ? 18
                 : 16;
      // Approx character width ≈ 0.55 × font-size for digits/colons/spaces.
      // Available button width ≈ 62px.  Solve: len × 0.55 × size ≤ 62
      const maxByWidth = Math.floor(62 / (l.text.length * 0.55));
      l.size = Math.max(10, Math.min(base, maxByWidth));
    }
  }

  // Distribute lines evenly
  const PAD = 7;
  const slotH = (72 - PAD * 2) / lines.length;
  const svgLines = lines.map((l, i) => {
    const mid = PAD + slotH * i + slotH / 2;
    const y   = Math.round(mid + l.size * 0.36);
    const clr = l.dimmed ? t.dim : color;
    const wt  = l.bold   ? 'bold'    : 'normal';
    return `<text x="36" y="${y}" font-family="sans-serif" font-size="${l.size}" font-weight="${wt}" fill="${clr}" text-anchor="middle">${escapeXml(l.text)}</text>`;
  });

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72">
  <rect width="72" height="72" fill="#0f0f19" rx="4"/>
  ${svgLines.join('\n  ')}
</svg>`;

  const b64 = Buffer.from(svg).toString('base64');
  log(`[render] ctx:${(context || '').slice(0, 8)} lines:${lines.length} time:${(lines.find(l => l.isTime) || {}).text || '-'}`);
  send({ event: 'setTitle', context, payload: { title: '', target: 0 } });
  send({ event: 'setImage', context, payload: { image: 'data:image/svg+xml;base64,' + b64, target: 0 } });
}

/* ---- Multi-timezone rendering ---- */
function buildDateLine(s, numTz) {
  const tz  = (numTz > 1 ? s.tz1_timezone : s.timezone) || null;
  const now = getTimeInZone(tz);
  const day   = now.getDate();
  const month = now.getMonth();
  const year  = now.getFullYear();
  const mFmt  = s.month_format || 'short';
  const monthStr = mFmt === 'long'   ? MON_LONG[month]
                 : mFmt === 'number' ? String(month + 1).padStart(2, '0')
                 : MON_SHORT[month];
  const parts = [];
  const fmt = s.date_format || 'DMY';
  if (s.show_day_of_week) parts.push(DAY_SHORT[now.getDay()]);
  if (fmt === 'DMY') {
    if (s.show_day   !== false) parts.push(String(day).padStart(2, '0'));
    if (s.show_month !== false) parts.push(monthStr);
    if (s.show_year)            parts.push(String(year));
  } else if (fmt === 'MDY') {
    if (s.show_month !== false) parts.push(monthStr);
    if (s.show_day   !== false) parts.push(String(day).padStart(2, '0'));
    if (s.show_year)            parts.push(String(year));
  } else {
    if (s.show_year)            parts.push(String(year));
    if (s.show_month !== false) parts.push(monthStr);
    if (s.show_day   !== false) parts.push(String(day).padStart(2, '0'));
  }
  return parts.join(' ');
}

function renderMultiTz(context, numTz) {
  const state = contexts[context];
  if (!state) return;
  const s     = state.settings;
  const t = getTheme(s.theme); const color = t.primary;

  // Font sizes scale with number of slots
  const timeBase = numTz <= 2 ? 18 : numTz === 3 ? 14 : numTz === 4 ? 12 : 10;
  const lblBase  = numTz <= 3 ?  9 : 8;

  const PAD      = 4;
  const showDate = s.show_date !== false;
  const dateStr  = showDate ? buildDateLine(s, numTz) : '';
  // Reserve 16px at the bottom when date is shown (separator + text)
  const slotAreaH = showDate ? 50 : 64;
  const slotH     = slotAreaH / numTz;
  const svgParts  = [];

  for (let i = 1; i <= numTz; i++) {
    const tz      = s['tz' + i + '_timezone'] || '';
    const label   = s['tz' + i + '_label']    || '';
    const showLbl = !!(s['tz' + i + '_show_label']) && label.length > 0;

    const now  = getTimeInZone(tz || null);
    const h24  = now.getHours();
    const m    = now.getMinutes();
    // Always 24h in multi-tz mode to save space
    const timeStr = String(h24).padStart(2, '0') + ':' + String(m).padStart(2, '0');

    // Cap font size by available width (reserve 34px for label when shown)
    const availW = showLbl ? 34 : 62;
    const maxByW = Math.floor(availW / (timeStr.length * 0.55));
    const tSize  = Math.max(7, Math.min(timeBase, maxByW));

    const midY  = PAD + slotH * (i - 1) + slotH / 2;
    const baseY = Math.round(midY + tSize * 0.36);

    if (showLbl) {
      const lbl  = label.length > 5 ? label.slice(0, 4) + '\u2026' : label;
      const lblY = Math.round(midY + lblBase * 0.36);
      svgParts.push(
        `<text x="4" y="${lblY}" font-family="sans-serif" font-size="${lblBase}" font-weight="normal" fill="${t.dim}" text-anchor="start">${escapeXml(lbl)}</text>`,
        `<text x="68" y="${baseY}" font-family="sans-serif" font-size="${tSize}" font-weight="bold" fill="${color}" text-anchor="end">${escapeXml(timeStr)}</text>`
      );
    } else {
      svgParts.push(
        `<text x="36" y="${baseY}" font-family="sans-serif" font-size="${tSize}" font-weight="bold" fill="${color}" text-anchor="middle">${escapeXml(timeStr)}</text>`
      );
    }

    // Separator between slots
    if (i < numTz) {
      const sepY = Math.round(PAD + slotH * i);
      svgParts.push(`<line x1="4" y1="${sepY}" x2="68" y2="${sepY}" stroke="${t.sep}" stroke-width="1"/>`);
    }
  }

  // Date line below slots
  if (showDate && dateStr) {
    const sepY  = PAD + slotAreaH + 2;
    const dateY = PAD + slotAreaH + 2 + 9;
    svgParts.push(
      `<line x1="4" y1="${sepY}" x2="68" y2="${sepY}" stroke="${t.sep}" stroke-width="1"/>`,
      `<text x="36" y="${dateY}" font-family="sans-serif" font-size="9" font-weight="normal" fill="${t.dim}" text-anchor="middle">${escapeXml(dateStr)}</text>`
    );
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72">
  <rect width="72" height="72" fill="#0f0f19" rx="4"/>
  ${svgParts.join('\n  ')}
</svg>`;

  const b64 = Buffer.from(svg).toString('base64');
  log(`[render-multi] ctx:${(context || '').slice(0, 8)} numTz:${numTz}`);
  send({ event: 'setTitle', context, payload: { title: '', target: 0 } });
  send({ event: 'setImage', context, payload: { image: 'data:image/svg+xml;base64,' + b64, target: 0 } });
}

/* ---- Timer ---- */
function startTimer(context) {
  stopTimer(context);
  const state = contexts[context];
  if (!state) return;
  renderClock(context);
  const ms = Math.max(100, (state.settings.refresh_interval || 1) * 1000);
  state.timer = setInterval(() => renderClock(context), ms);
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
      log(`[willAppear] ctx:${(context || '').slice(0, 8)} action:${(msg.payload && msg.payload.action) || '?'}`);
      contexts[context] = { settings: s, timer: null };
      startTimer(context);
      break;
    }

    case 'willDisappear':
      log(`[willDisappear] ctx:${(context || '').slice(0, 8)}`);
      stopTimer(context);
      delete contexts[context];
      break;

    case 'didReceiveSettings': {
      const s = msg.payload.settings || {};
      if (s.debugLog != null) debugLog = !!s.debugLog;
      if (contexts[context]) {
        contexts[context].settings = s;
        startTimer(context);
      }
      break;
    }

    case 'keyDown':
      log(`[keyDown] ctx:${(context || '').slice(0, 8)}`);
      startTimer(context);
      break;
  }
}

/* ---- Entry points ---- */
if (typeof window !== 'undefined') {
  window.connectElgatoStreamDeckSocket = function (port, pluginUUID, registerEvent) {
    connect(port, pluginUUID, registerEvent);
  };
}

if (typeof process !== 'undefined' && process.argv && process.argv.length > 2) {
  const argv = process.argv.slice(2);
  const p = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^-+/, '');
    const val = argv[i + 1];
    if (val !== undefined && !val.startsWith('-')) { p[key] = val; i++; }
  }
  log(`[init] platform:${process.platform} port:${p.port}`);
  if (p.port && WS) connect(p.port, p.pluginUUID || '', p.registerEvent || 'registerPlugin');
  else log('[init] missing port or WS — not connecting');
}
