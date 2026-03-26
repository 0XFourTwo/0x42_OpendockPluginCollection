'use strict';

const https  = require('https');
const fs     = require('fs');
const path   = require('path');
const { spawn } = require('child_process');

/* ------------------------------------------------------------------ */
/*  Logging                                                             */
/* ------------------------------------------------------------------ */

const LOG_DIR  = path.join(__dirname, 'log');
const LOG_FILE = path.join(LOG_DIR, 'debug.log');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

let debugLog = false;

function log(msg) {
  console.log('[StockTicker]', msg);
  if (!debugLog) return;
  try { fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${msg}\n`); } catch (_) {}
}
function escapeXml(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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

const DEFAULT_STOCKS  = ['MSFT', 'AAPL', 'BTC', '0700.HK', '1810.HK', '7203.T', 'ETH'];
const DEFAULT_REGION  = 'US';
const CRYPTO_REGIONS  = new Set(['BA']); // BA = Binance
const CRYPTO_SHORTHANDS = { BTC: 'BTCUSDT.BA', ETH: 'ETHUSDT.BA' };
const DEFAULT_REFRESH_S = 8; // default price refresh interval in seconds

// Parse "0700.HK" → { key: "700.HK",   code: "700",     region: "HK" }
// Parse "AAPL"    → { key: "AAPL",     code: "AAPL",    region: "US" }
// Parse "BTC"     → expanded to "BTCUSDT.BA" via CRYPTO_SHORTHANDS
function parseSymbol(raw) {
  const upper    = raw.toUpperCase();
  const expanded = CRYPTO_SHORTHANDS[upper] || upper;
  const dot      = expanded.lastIndexOf('.');
  let code, region;
  if (dot !== -1) {
    code   = expanded.slice(0, dot);
    region = expanded.slice(dot + 1);
  } else {
    code   = expanded;
    region = DEFAULT_REGION;
  }
  // Strip leading zeros from numeric codes (e.g. HK stocks: 0700 → 700)
  if (/^\d+$/.test(code)) code = String(parseInt(code, 10));
  const key = region === DEFAULT_REGION ? code : code + '.' + region;
  return { key, code, region };
}

// Open a URL in the default browser (cross-platform)
function openUrl(url) {
  const cmd  = process.platform === 'win32' ? 'cmd'
             : process.platform === 'darwin' ? 'open'
             : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref();
}

// Extract English company name from API response data
function extractName(data, fallback) {
  if (!data) return fallback;
  if (data.l) return data.l.charAt(0).toUpperCase() + data.l.slice(1);
  if (data.n && /^[\x20-\x7E]+$/.test(data.n)) return data.n;
  return fallback;
}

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
/*  Per-context state + shared price cache                             */
/* ------------------------------------------------------------------ */

// context → { token, stocks, stockIndex, timer, cycleInterval, refreshInterval, emergencyUrl }
const contexts   = {};
// key → { price, chp }
const priceCache = {};
// key → company name string
const nameCache  = {};
// key → timestamp of last successful price fetch
const lastFetched = {};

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

function setLabel(context, key, price, chp) {
  send({ event: 'setTitle', context, payload: { title: '', target: 0 } });
  const state     = contexts[context] || {};
  const showLabel = !!state.showLabel;
  const t         = getTheme((contexts[context] || {}).theme);
  const color     = chp != null && chp < 0 ? '#FF5555' : t.primary;
  const name      = nameCache[key] || '';
  const symbol    = parseSymbol(key).code;
  const labelText = (state.labelText || '').trim() || name;

  let svgInner;
  if (showLabel && labelText) {
    const pctLine = chp == null ? '' : `<text x="36" y="64" font-family="sans-serif" font-size="11" font-weight="bold" fill="${color}" text-anchor="middle">${chp > 0 ? '+' : ''}${chp.toFixed(2)}%</text>`;
    svgInner = `<text x="36" y="20" font-family="sans-serif" font-size="10" font-weight="bold" fill="${color}" text-anchor="middle">${escapeXml(labelText)}</text>
    <text x="36" y="38" font-family="sans-serif" font-size="13" font-weight="bold" fill="${color}" text-anchor="middle">${escapeXml(symbol)}</text>
    <text x="36" y="54" font-family="sans-serif" font-size="13" font-weight="bold" fill="${color}" text-anchor="middle">${price}</text>
    ${pctLine}`;
  } else {
    const pctLine = chp == null ? '' : `<text x="36" y="58" font-family="sans-serif" font-size="11" font-weight="bold" fill="${color}" text-anchor="middle">${chp > 0 ? '+' : ''}${chp.toFixed(2)}%</text>`;
    svgInner = `<text x="36" y="28" font-family="sans-serif" font-size="13" font-weight="bold" fill="${color}" text-anchor="middle">${escapeXml(symbol)}</text>
    <text x="36" y="44" font-family="sans-serif" font-size="15" font-weight="bold" fill="${color}" text-anchor="middle">${price}</text>
    ${pctLine}`;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72">
    <rect width="72" height="72" fill="#0f0f19" rx="4"/>
    ${svgInner}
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
      startTicker(context, s.token || '', parseStocks(s.tickers), s.cycleInterval || 5, Math.max(1, s.refreshInterval || DEFAULT_REFRESH_S), s.emergencyUrl || '', s.show_label, s.label_text, s.theme || DEFAULT_THEME);
      break;
    }

    case 'keyDown': {
      log(`[keyDown] ctx:${(context || '').slice(0, 8)}`);
      const state = contexts[context];
      if (!state) { log('[keyDown] no state'); break; }
      if (state.emergencyUrl) openUrl(state.emergencyUrl);
      else advanceStock(context);
      break;
    }

    case 'willDisappear':
      log(`[willDisappear] ctx:${(context || '').slice(0, 8)}`);
      stopTicker(context);
      break;

    case 'didReceiveSettings': {
      const s = msg.payload.settings || {};
      if (s.debugLog != null) { debugLog = !!s.debugLog; log('[debug] logging ' + (debugLog ? 'enabled' : 'disabled')); }
      stopTicker(context);
      startTicker(context, s.token || '', parseStocks(s.tickers), s.cycleInterval || 5, Math.max(1, s.refreshInterval || DEFAULT_REFRESH_S), s.emergencyUrl || '', s.show_label, s.label_text, s.theme || DEFAULT_THEME);
      break;
    }
  }
}

/* ------------------------------------------------------------------ */
/*  Ticker logic                                                        */
/* ------------------------------------------------------------------ */

function parseStocks(str) {
  if (!str || !str.trim()) return DEFAULT_STOCKS;
  return str.split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
}

function startTicker(context, token, stocks, cycleInterval, refreshInterval, emergencyUrl, showLabel, labelText, theme) {
  stopTicker(context);
  contexts[context] = { token, stocks, stockIndex: 0, timer: null, cycleInterval, refreshInterval, emergencyUrl, showLabel: !!showLabel, labelText: labelText || '', theme: theme || DEFAULT_THEME };
  showCached(context);
  scheduleNext(context); // start cycle immediately for consistent timing

  if (token) {
    (async () => {
      // Fetch all names in parallel; retry if cached value is the raw code (prior failed fetch)
      await Promise.all(stocks.map(async (raw) => {
        const { key, code, region } = parseSymbol(raw);
        if (!nameCache[key] || nameCache[key] === code) nameCache[key] = await fetchName(code, region, token);
      }));

      if (!contexts[context]) return;
      if (contexts[context].stockIndex === 0) showCached(context);

      // Fetch initial price for stock 0 if still displayed
      if (contexts[context].stockIndex !== 0) return;
      const { key, code, region } = parseSymbol(stocks[0]);
      if (Date.now() - (lastFetched[key] || 0) >= (contexts[context].refreshInterval || DEFAULT_REFRESH_S) * 1000) {
        try {
          const { price, chp } = await fetchPrice(code, region, token);
          if (!contexts[context] || contexts[context].stockIndex !== 0) return;
          priceCache[key] = { price, chp };
          lastFetched[key] = Date.now();
          setLabel(context, key, '$' + price, chp);
        } catch (e) {
          lastFetched[key] = Date.now(); // throttle retries even on failure
          log('Error fetching initial ' + key + ': ' + e.message);
        }
      }
    })();
  }
}

function stopTicker(context) {
  if (contexts[context]) {
    clearTimeout(contexts[context].timer);
    delete contexts[context];
  }
}

// Advance to the next stock using cached price, reset the timer
function advanceStock(context) {
  const state = contexts[context];
  if (!state) return;
  clearTimeout(state.timer);
  state.stockIndex = (state.stockIndex + 1) % state.stocks.length;
  showCached(context);
  scheduleNext(context);
}

// Display current stock using whatever is in the cache
function showCached(context) {
  const state = contexts[context];
  if (!state) return;
  const { key } = parseSymbol(state.stocks[state.stockIndex]);
  const cached = priceCache[key];
  if (cached) {
    setLabel(context, key, '$' + cached.price, cached.chp);
  } else {
    setLabel(context, key, state.token ? '...' : 'No token', null);
  }
}

function scheduleNext(context) {
  if (!contexts[context]) return;
  clearTimeout(contexts[context].timer);
  const ms = (contexts[context].cycleInterval || 5) * 1000;
  contexts[context].timer = setTimeout(() => fetchTick(context), ms);
}

async function fetchTick(context) {
  const state = contexts[context];
  if (!state) return;

  const { token, stocks, stockIndex } = state;
  const nextIndex = (stockIndex + 1) % stocks.length;

  // Advance display and reschedule immediately — don't wait for the fetch
  contexts[context].stockIndex = nextIndex;
  showCached(context);
  scheduleNext(context);

  // Fetch in background only if the price is stale
  if (token) {
    const { key, code, region } = parseSymbol(stocks[nextIndex]);
    if (Date.now() - (lastFetched[key] || 0) >= (state.refreshInterval || DEFAULT_REFRESH_S) * 1000) {
      try {
        const { price, chp } = await fetchPrice(code, region, token);
        priceCache[key] = { price, chp };
        lastFetched[key] = Date.now();
        if (contexts[context] && contexts[context].stockIndex === nextIndex) {
          setLabel(context, key, '$' + price, chp);
        }
      } catch (e) {
        lastFetched[key] = Date.now(); // throttle retries even on failure
        log('Error fetching ' + key + ': ' + e.message);
      }
    }
  }
}

function fetchPrice(code, region, token) {
  return new Promise((resolve, reject) => {
    const base = CRYPTO_REGIONS.has(region) ? 'crypto' : 'stock';
    const url = 'https://api.itick.org/' + base + '/quote?region=' + region + '&code=' + code;
    log(`[HTTP GET] ${url}`);
    const req  = https.get(url, { headers: { token, accept: 'application/json' } }, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (json.code !== 0) return reject(new Error(json.msg || 'API error'));
          const price = json.data.ld;
          const chp   = json.data.chp;
          resolve({
            price: typeof price === 'number' ? price.toFixed(2) : String(price),
            chp:   typeof chp   === 'number' ? chp : null
          });
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(5000, () => { req.destroy(); reject(new Error('timeout')); });
  });
}

function fetchName(code, region, token) {
  return new Promise((resolve) => {
    if (CRYPTO_REGIONS.has(region)) return resolve(code); // no name endpoint for crypto
    const url = 'https://api.itick.org/stock/info?region=' + region + '&code=' + code + '&type=stock';
    const req  = https.get(url, { headers: { token, accept: 'application/json' } }, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          resolve(extractName(json.data, code));
        } catch (e) {
          resolve(code);
        }
      });
    });
    req.on('error', () => resolve(code));
    req.setTimeout(5000, () => { req.destroy(); resolve(code); });
  });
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
