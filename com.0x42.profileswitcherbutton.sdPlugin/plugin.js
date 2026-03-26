'use strict';

const os   = require('os');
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
  console.log('[ProfileButton]', msg);
  if (!debugLog) return;
  try { fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${msg}\n`); } catch (_) {}
}

/* ------------------------------------------------------------------ */
/*  Themes                                                              */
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
/*  WebSocket                                                           */
/* ------------------------------------------------------------------ */

let WS = null, socket = null, altSocket = null, pluginUUID = '';
try { const m = require('ws'); WS = m.WebSocket || m; } catch (_) {}

/* ------------------------------------------------------------------ */
/*  Per-context state                                                   */
/* ------------------------------------------------------------------ */

// context → { settings, device }
const contexts = {};

/* ------------------------------------------------------------------ */
/*  Profile helpers                                                     */
/* ------------------------------------------------------------------ */

const APPDATA         = process.env.APPDATA || os.homedir();
const SD_PROFILES_DIR = path.join(APPDATA, 'HotSpot', 'StreamDock', 'profiles');
const SD_CONFIG_INI   = path.join(APPDATA, 'HotSpot', 'StreamDock', 'config', 'StreamDockConfig.ini');
const OD_PROFILES_DIR = path.join(os.homedir(), '.config', 'opendeck', 'profiles');

function readIniSection(iniPath, sectionPredicate) {
  try {
    const lines = fs.readFileSync(iniPath, 'utf8').split(/\r?\n/);
    let inSection = false, result = {};
    for (const line of lines) {
      if (line.startsWith('[')) { inSection = sectionPredicate(line.trim()); continue; }
      if (!inSection) continue;
      const m = line.match(/^(\w+)=(.+)/);
      if (m) result[m[1]] = m[2].trim();
    }
    return result;
  } catch (_) { return {}; }
}

function readCurrentDeviceModel() {
  try {
    const lines = fs.readFileSync(SD_CONFIG_INI, 'utf8').split(/\r?\n/);
    let inSection = false;
    for (const line of lines) {
      if (line.trim() === '[StreamDockCurrentDevice]') { inSection = true; continue; }
      if (inSection) {
        if (line.startsWith('[')) break;
        const m = line.match(/^Device=(.+)/);
        if (m) return m[1].trim();
      }
    }
  } catch (_) {}
  return null;
}

function readCurrentProfileWindows() {
  try {
    const deviceModel = readCurrentDeviceModel();
    const lines = fs.readFileSync(SD_CONFIG_INI, 'utf8').split(/\r?\n/);
    let section = {}, sections = [];
    for (const line of lines) {
      if (line.startsWith('[')) { sections.push(section); section = {}; }
      else { const m = line.match(/^(\w+)=(.+)/); if (m) section[m[1]] = m[2].trim(); }
    }
    sections.push(section);
    for (const s of sections) {
      if (s.DeviceUUID === deviceModel && s.sdProfileName) {
        // Find profile Name from its manifest
        const profileDir = path.join(SD_PROFILES_DIR, s.sdProfileName);
        const mf = JSON.parse(fs.readFileSync(path.join(profileDir, 'manifest.json'), 'utf8'));
        return mf.Name || null;
      }
    }
  } catch (_) {}
  return null;
}

function discoverProfilesWindows() {
  const deviceModel = readCurrentDeviceModel();
  const names = [];
  try {
    for (const entry of fs.readdirSync(SD_PROFILES_DIR)) {
      if (!entry.endsWith('.sdProfile')) continue;
      try {
        const data = JSON.parse(fs.readFileSync(path.join(SD_PROFILES_DIR, entry, 'manifest.json'), 'utf8'));
        if (deviceModel && data.DeviceUUID !== deviceModel) continue;
        if (data.Name) names.push(data.Name);
      } catch (_) {}
    }
  } catch (_) {}
  return names.sort((a, b) => a.localeCompare(b));
}

function readOpenDeckDeviceId() {
  try {
    return fs.readdirSync(OD_PROFILES_DIR).find(e => {
      try { return fs.statSync(path.join(OD_PROFILES_DIR, e)).isDirectory(); } catch { return false; }
    }) || null;
  } catch (_) { return null; }
}

function readCurrentProfile() {
  if (process.platform === 'win32') return readCurrentProfileWindows();
  const deviceId = readOpenDeckDeviceId();
  if (!deviceId) return null;
  try {
    const data = JSON.parse(fs.readFileSync(path.join(OD_PROFILES_DIR, deviceId + '.json'), 'utf8'));
    return data.selected_profile || null;
  } catch (_) { return null; }
}

function discoverProfiles() {
  if (process.platform === 'win32') return discoverProfilesWindows();
  const deviceId = readOpenDeckDeviceId();
  if (!deviceId) return [];
  try {
    return fs.readdirSync(path.join(OD_PROFILES_DIR, deviceId))
      .filter(f => f.endsWith('.json'))
      .map(f => f.slice(0, -5))
      .sort((a, b) => a.localeCompare(b));
  } catch (_) { return []; }
}

/* ------------------------------------------------------------------ */
/*  Button rendering                                                    */
/* ------------------------------------------------------------------ */

function escapeXml(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function trunc(s, max) {
  return s.length > max ? s.slice(0, max - 1) + '\u2026' : s;
}

function renderButton(context) {
  const state = contexts[context];
  if (!state) return;

  const t         = getTheme(state.settings.theme);
  const direction = state.settings.direction || 'next';
  const isPrev    = direction === 'prev';
  const current   = readCurrentProfile() || '';
  const profiles  = discoverProfiles();
  const idx       = profiles.indexOf(current);
  const prevScene = profiles.length ? profiles[((idx - 1) + profiles.length) % profiles.length] : '';
  const nextScene = profiles.length ? profiles[(idx + 1) % profiles.length] : '';

  send({ event: 'setTitle', context, payload: { title: '', target: 0 } });

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72">
  <rect width="72" height="72" fill="#0f0f19" rx="4"/>
  ${isPrev ? `<text x="36" y="10" font-family="sans-serif" font-size="8" fill="${t.dim}" text-anchor="middle">\u25B2</text>` : ''}
  <text x="36" y="20" font-family="sans-serif" font-size="8" fill="${t.dim}" text-anchor="middle">${escapeXml(trunc(prevScene || '\u2014', 11))}</text>
  <line x1="6" y1="25" x2="66" y2="25" stroke="${t.sep}" stroke-width="1"/>
  <text x="36" y="42" font-family="sans-serif" font-size="13" font-weight="bold" fill="${current ? t.primary : t.dim}" text-anchor="middle">${escapeXml(trunc(current || '\u2014', 8))}</text>
  <line x1="6" y1="48" x2="66" y2="48" stroke="${t.sep}" stroke-width="1"/>
  <text x="36" y="58" font-family="sans-serif" font-size="8" fill="${t.dim}" text-anchor="middle">${escapeXml(trunc(nextScene || '\u2014', 11))}</text>
  ${!isPrev ? `<text x="36" y="69" font-family="sans-serif" font-size="8" fill="${t.dim}" text-anchor="middle">\u25BC</text>` : ''}
</svg>`;

  const b64 = Buffer.from(svg).toString('base64');
  send({ event: 'setImage', context, payload: { image: 'data:image/svg+xml;base64,' + b64, target: 0 } });
}

/* ------------------------------------------------------------------ */
/*  Switch                                                              */
/* ------------------------------------------------------------------ */

function switchProfileViaPS(profileName) {
  const { spawn } = require('child_process');
  const safeName = profileName.replace(/'/g, "''");
  const ps = `
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$ae   = [System.Windows.Automation.AutomationElement]
$root = $ae::RootElement
$cond = [System.Windows.Automation.PropertyCondition]::new($ae::ClassNameProperty, 'StreamDock')
$sd   = $root.FindFirst([System.Windows.Automation.TreeScope]::Children, $cond)
if (-not $sd) { Write-Error 'StreamDock window not found'; exit 1 }
$nameCond  = [System.Windows.Automation.PropertyCondition]::new($ae::NameProperty, '${safeName}')
$classCond = [System.Windows.Automation.PropertyCondition]::new($ae::ClassNameProperty, 'SDRadioButton')
$andCond   = [System.Windows.Automation.AndCondition]::new($nameCond, $classCond)
$btn = $sd.FindFirst([System.Windows.Automation.TreeScope]::Subtree, $andCond)
if (-not $btn) { Write-Error "Scene button '${safeName}' not found"; exit 1 }
$invoke = $btn.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
$invoke.Invoke()
Write-Host "Switched to scene: ${safeName}"
`.trim();
  const encoded = Buffer.from(ps, 'utf16le').toString('base64');
  const child = spawn('powershell', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded]);
  let stdout = '', stderr = '';
  child.stdout && child.stdout.on('data', d => { stdout += d.toString(); });
  child.stderr && child.stderr.on('data', d => { stderr += d.toString(); });
  child.on('close', code => {
    if (stdout.trim()) log('[ps] ' + stdout.trim());
    if (code !== 0)    log('[ps err] ' + (stderr.trim() || 'exit ' + code));
  });
  child.on('error', e => log('[ps spawn error] ' + e.message));
}

function switchToProfile(context) {
  const state = contexts[context];
  if (!state) return;
  const direction = state.settings.direction || 'next';
  const profiles  = discoverProfiles();
  if (!profiles.length) { log('No scenes found'); return; }

  const current = readCurrentProfile() || '';
  const idx     = profiles.indexOf(current);
  const nextIdx = ((idx + (direction === 'prev' ? -1 : 1)) + profiles.length) % profiles.length;
  const target  = profiles[nextIdx];

  log(`Switching scene ${direction}: "${current}" → "${target}"`);

  if (process.platform === 'win32') {
    switchProfileViaPS(target);
    return;
  }

  const device = state.device;
  if (altSocket && altSocket.readyState === 1) {
    altSocket.send(JSON.stringify({ event: 'switchProfile', device, profile: target }));
  } else {
    log('altSocket not ready');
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
      contexts[context] = { settings, device: msg.device };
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
      renderButton(context);
      break;
    }

    case 'keyDown':
      switchToProfile(context);
      // Re-render after a short delay so the current-scene display updates
      setTimeout(() => renderButton(context), 600);
      break;
  }
}

/* ------------------------------------------------------------------ */
/*  Connection                                                          */
/* ------------------------------------------------------------------ */

function connectAlt(port) {
  const ALT_UUID = 'opendeck_alternative_elgato_implementation';
  altSocket = new WS('ws://127.0.0.1:' + port);
  altSocket.addEventListener('open', () => {
    log('[WS-alt] connected');
    altSocket.send(JSON.stringify({ event: 'registerPlugin', uuid: ALT_UUID }));
  });
  altSocket.addEventListener('error', (e) => log('[WS-alt] error: ' + (e.message || String(e))));
  altSocket.addEventListener('close', () => { log('[WS-alt] disconnected'); altSocket = null; });
}

function connect(port, uuid, registerEvent) {
  pluginUUID = uuid || '';
  log(`[WS] connecting ws://127.0.0.1:${port} uuid:${pluginUUID.slice(0, 8)}`);
  socket = new WS('ws://127.0.0.1:' + port);
  if (process.platform !== 'win32') connectAlt(port);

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

  socket.addEventListener('error', (e) => log('[WS] error: ' + (e.message || String(e))));
  socket.addEventListener('close', () => {
    log('[WS] disconnected');
    if (typeof process !== 'undefined') process.exit(0);
  });
}

function send(obj) {
  if (socket && socket.readyState === 1) socket.send(JSON.stringify(obj));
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
