'use strict';

const fs   = require('fs');
const path = require('path');

/* ------------------------------------------------------------------ */
/*  Logging                                                             */
/* ------------------------------------------------------------------ */

const LOG_DIR  = path.join(__dirname, 'log');
const LOG_FILE = path.join(LOG_DIR, 'debug.log');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

let debugLog = false;

function log(msg) {
  console.log('[Slideshow]', msg);
  if (!debugLog) return;
  try { fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${msg}\n`); } catch (_) {}
}

/* ------------------------------------------------------------------ */
/*  Scan images folder on startup (excludes icon.*)                    */
/* ------------------------------------------------------------------ */

function loadAllImages() {
  const imagesDir = path.join(__dirname, 'images');
  const imageExts = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp']);
  const images = [];

  for (const file of fs.readdirSync(imagesDir)) {
    const ext = file.split('.').pop().toLowerCase();
    if (!imageExts.has(ext)) continue;
    if (file.toLowerCase().startsWith('icon.')) continue;
    const mime = (ext === 'jpg' || ext === 'jpeg') ? 'image/jpeg' : 'image/' + ext;
    const data = fs.readFileSync(path.join(imagesDir, file)).toString('base64');
    images.push('data:' + mime + ';base64,' + data);
  }

  return images;
}

const IMAGES = loadAllImages();
const DEFAULT_DELAY_S = 5;

/* ------------------------------------------------------------------ */
/*  Environment detection                                               */
/* ------------------------------------------------------------------ */

let WS = typeof WebSocket !== 'undefined' ? WebSocket : null;
try {
  const wsModule = require('ws');
  WS = wsModule.WebSocket || wsModule;
} catch (_) {}

/* ------------------------------------------------------------------ */
/*  Plugin logic                                                        */
/* ------------------------------------------------------------------ */

let socket = null;
const indices = {}; // context → current image index
const timers  = {}; // context → interval ID
const delays  = {}; // context → delay in seconds

function connect(port, pluginUUID, registerEvent) {
  if (!WS) { log('No WebSocket implementation available.'); return; }

  log(`[WS] connecting ws://127.0.0.1:${port} uuid:${(pluginUUID || '').slice(0, 8)}`);
  socket = new WS('ws://127.0.0.1:' + port);

  socket.addEventListener('open', () => {
    log('[WS] connected, ' + IMAGES.length + ' image(s) loaded');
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
    if (typeof process !== 'undefined' && typeof process.exit === 'function') {
      process.exit(0);
    }
  });
}

function send(obj) {
  if (socket && socket.readyState === 1 /* OPEN */) {
    log(`[WS->] ${obj.event}${obj.context ? ' ctx:' + obj.context.slice(0, 8) : ''}`);
    socket.send(JSON.stringify(obj));
  }
}

function showImage(context) {
  if (IMAGES.length === 0) return;
  send({ event: 'setTitle', context, payload: { title: '', target: 0 } });
  send({
    event: 'setImage',
    context,
    payload: { image: IMAGES[indices[context]], target: 0 }
  });
}

function advance(context) {
  if (IMAGES.length === 0) return;
  indices[context] = (indices[context] + 1) % IMAGES.length;
  showImage(context);
}

function startTimer(context) {
  stopTimer(context);
  const ms = (delays[context] || DEFAULT_DELAY_S) * 1000;
  timers[context] = setInterval(() => advance(context), ms);
}

function stopTimer(context) {
  if (timers[context]) {
    clearInterval(timers[context]);
    delete timers[context];
  }
}

function handleMessage(msg) {
  const { event, context } = msg;

  switch (event) {
    case 'willAppear': {
      const s = msg.payload.settings || {};
      if (s.debugLog != null) { debugLog = !!s.debugLog; log('[debug] logging ' + (debugLog ? 'enabled' : 'disabled')); }
      log(`[willAppear] ctx:${(context || '').slice(0, 8)}`);
      delays[context]  = s.delay || DEFAULT_DELAY_S;
      indices[context] = 0;
      showImage(context);
      startTimer(context);
      break;
    }

    case 'didReceiveSettings': {
      const s = msg.payload.settings || {};
      if (s.debugLog != null) { debugLog = !!s.debugLog; log('[debug] logging ' + (debugLog ? 'enabled' : 'disabled')); }
      delays[context] = s.delay || DEFAULT_DELAY_S;
      startTimer(context); // restart with new delay
      break;
    }

    case 'willDisappear': {
      log(`[willDisappear] ctx:${(context || '').slice(0, 8)}`);
      stopTimer(context);
      delete indices[context];
      delete delays[context];
      break;
    }

    case 'keyDown': {
      log(`[keyDown] ctx:${(context || '').slice(0, 8)}`);
      advance(context);
      startTimer(context); // reset timer so it doesn't fire immediately after manual advance
      break;
    }
  }
}


/* ------------------------------------------------------------------ */
/*  Entry points                                                        */
/* ------------------------------------------------------------------ */

if (typeof window !== 'undefined') {
  window.connectElgatoStreamDeckSocket = function (port, pluginUUID, registerEvent) {
    connect(port, pluginUUID, registerEvent);
  };
}

if (typeof process !== 'undefined' && process.argv && process.argv.length > 2) {
  const argv = process.argv.slice(2);
  const p    = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^-+/, '');
    const val = argv[i + 1];
    if (val !== undefined && !val.startsWith('-')) {
      p[key] = val;
      i++;
    }
  }
  log(`[init] platform:${process.platform} port:${p.port} uuid:${(p.pluginUUID || '').slice(0, 8)}`);
  if (p.port && WS) {
    connect(p.port, p.pluginUUID || '', p.registerEvent || 'registerPlugin');
  } else {
    log('[init] missing port or WS module — not connecting');
  }
}
