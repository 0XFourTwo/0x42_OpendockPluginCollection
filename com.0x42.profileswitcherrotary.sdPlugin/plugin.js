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

let debugLog        = false;
let showLabel       = true;
let labelText       = '';
let showPrevProfile = true;
let showNextProfile = true;
let currentTheme    = DEFAULT_THEME;

function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function log(msg) {
  console.log('[ProfileSwitcher]', msg);
  if (!debugLog) return;
  try { fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${msg}\n`); } catch (_) {}
}

/* ------------------------------------------------------------------ */
/*  Paths                                                               */
/* ------------------------------------------------------------------ */

const APPDATA      = process.env.APPDATA || os.homedir();
const SD_BASE      = path.join(APPDATA, 'HotSpot', 'StreamDock');
const PROFILES_DIR = path.join(SD_BASE, 'profiles');
const CONFIG_INI   = path.join(SD_BASE, 'config', 'StreamDockConfig.ini');

// OpenDeck (Linux / macOS)
const OD_PROFILES_DIR = path.join(os.homedir(), '.config', 'opendeck', 'profiles');

// Parse the INI to find the currently connected device model (e.g. "MBox-N4E")
function readCurrentDeviceModel() {
  try {
    const lines  = fs.readFileSync(CONFIG_INI, 'utf8').split(/\r?\n/);
    let inSection = false;
    for (const line of lines) {
      if (line.trim() === '[StreamDockCurrentDevice]') { inSection = true; continue; }
      if (inSection) {
        if (line.startsWith('[')) break;
        const m = line.match(/^Device=(.+)/);
        if (m) return m[1].trim();
      }
    }
  } catch (e) { log('readCurrentDeviceModel error: ' + e.message); }
  return null;
}

// Returns the UUID of the currently active profile for the given device model
function readCurrentProfileUUID(deviceModel) {
  try {
    const lines = fs.readFileSync(CONFIG_INI, 'utf8').split(/\r?\n/);
    // Collect each section's key-value pairs, then find the one with DeviceUUID=deviceModel
    let section = {};
    let sections = [];
    for (const line of lines) {
      if (line.startsWith('[')) {
        sections.push(section);
        section = {};
      } else {
        const m = line.match(/^(\w+)=(.+)/);
        if (m) section[m[1]] = m[2].trim();
      }
    }
    sections.push(section);
    for (const s of sections) {
      if (s.DeviceUUID === deviceModel && s.sdProfileName) {
        return s.sdProfileName.replace('.sdProfile', '');
      }
    }
  } catch (e) { log('readCurrentProfileUUID error: ' + e.message); }
  return null;
}

// OpenDeck: returns the device ID directory name under OD_PROFILES_DIR
function readOpenDeckDeviceId() {
  try {
    return fs.readdirSync(OD_PROFILES_DIR).find(e => {
      try { return fs.statSync(path.join(OD_PROFILES_DIR, e)).isDirectory(); } catch { return false; }
    }) || null;
  } catch (e) { log('readOpenDeckDeviceId error: ' + e.message); return null; }
}

// OpenDeck: returns the selected_profile name from ~/.config/opendeck/profiles/<deviceId>.json
function readOpenDeckCurrentProfile(deviceId) {
  try {
    const f    = path.join(OD_PROFILES_DIR, deviceId + '.json');
    const data = JSON.parse(fs.readFileSync(f, 'utf8'));
    return data.selected_profile || null;
  } catch (e) { log('readOpenDeckCurrentProfile error: ' + e.message); return null; }
}

// Returns array of { name, uuid } for profiles matching deviceModel
// Read the profile display order directly from the Stream Dock UI via PowerShell UI Automation
function readUIProfileOrder() {
  try {
    const { spawnSync } = require('child_process');
    const ps = `
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$ae   = [System.Windows.Automation.AutomationElement]
$root = $ae::RootElement
$cond = [System.Windows.Automation.PropertyCondition]::new($ae::ClassNameProperty, 'StreamDock')
$sd   = $root.FindFirst([System.Windows.Automation.TreeScope]::Children, $cond)
if (-not $sd) { exit 1 }
$cls  = [System.Windows.Automation.PropertyCondition]::new($ae::ClassNameProperty, 'SDRadioButton')
$btns = $sd.FindAll([System.Windows.Automation.TreeScope]::Subtree, $cls)
$names = @()
foreach ($b in $btns) { $names += $b.Current.Name }
Write-Output ($names -join '|')
`;
    const r = spawnSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8', timeout: 5000 });
    if (r.status === 0 && r.stdout.trim()) {
      return r.stdout.trim().split('|').filter(n => n.length > 0);
    }
  } catch (e) { log('readUIProfileOrder error: ' + e.message); }
  return [];
}

function readProfilesStreamDock(deviceModel) {
  // Build a map of name → uuid from the profile directories
  const byName = {};
  try {
    for (const entry of fs.readdirSync(PROFILES_DIR)) {
      if (!entry.endsWith('.sdProfile')) continue;
      try {
        const mf   = path.join(PROFILES_DIR, entry, 'manifest.json');
        const data = JSON.parse(fs.readFileSync(mf, 'utf8'));
        if (deviceModel && data.DeviceUUID !== deviceModel) continue;
        if (data.Name) byName[data.Name] = entry.replace('.sdProfile', '');
      } catch (_) {}
    }
  } catch (e) { log('readProfilesStreamDock error: ' + e.message); }

  // Order by what the Stream Dock UI actually shows
  const order   = readUIProfileOrder();
  const results = order
    .filter(name => byName[name])
    .map(name => ({ name, uuid: byName[name] }));

  // Append any profiles not found in UI (safety fallback)
  for (const [name, uuid] of Object.entries(byName)) {
    if (!results.find(p => p.name === name)) results.push({ name, uuid });
  }

  log(`Profiles for ${deviceModel}: [${results.map(p => p.name).join(', ')}]`);
  return results;
}

/* ------------------------------------------------------------------ */
/*  WebSocket setup                                                     */
/* ------------------------------------------------------------------ */

let WS          = null;
let socket      = null;
let altSocket   = null;
let pluginUUID  = '';

try {
  const wsModule = require('ws');
  WS = wsModule.WebSocket || wsModule;
} catch (_) {}

/* ------------------------------------------------------------------ */
/*  Per-context state                                                   */
/* ------------------------------------------------------------------ */

// context → { device, profiles[], profileIndex, switchTimer }
const contexts = {};

/* ------------------------------------------------------------------ */
/*  Profile discovery                                                   */
/* ------------------------------------------------------------------ */

function loadProfiles() {
  const deviceModel = readCurrentDeviceModel();
  log('Current device model: ' + deviceModel);

  // Stream Dock mode
  try {
    const entries = fs.readdirSync(PROFILES_DIR);
    if (entries.some(e => e.endsWith('.sdProfile'))) {
      return readProfilesStreamDock(deviceModel);
    }
  } catch (_) {}

  // OpenDeck fallback: ~/.config/opendeck/profiles/<deviceId>/<name>.json
  const odBase = OD_PROFILES_DIR;
  try {
    const candidates = deviceModel
      ? [deviceModel, ...fs.readdirSync(odBase).filter(e => { try { return fs.statSync(path.join(odBase, e)).isDirectory(); } catch { return false; } })]
      : fs.readdirSync(odBase).filter(e => { try { return fs.statSync(path.join(odBase, e)).isDirectory(); } catch { return false; } });
    for (const id of candidates) {
      const dir  = path.join(odBase, id);
      const list = fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => ({ name: f.slice(0, -5), uuid: f.slice(0, -5) })).sort((a, b) => a.name.localeCompare(b.name));
      if (list.length) { log('OpenDeck profiles for ' + id + ': ' + list.map(p => p.name).join(', ')); return list; }
    }
  } catch (e) { log('OpenDeck fallback error: ' + e.message); }

  return [];
}

/* ------------------------------------------------------------------ */
/*  OpenDeck connection                                                 */
/* ------------------------------------------------------------------ */

function connectAlt(port) {
  const ALT_UUID = 'opendeck_alternative_elgato_implementation';
  log(`[WS-alt] connecting ws://127.0.0.1:${port}`);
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
/*  Display                                                             */
/* ------------------------------------------------------------------ */

function renderProfile(context) {
  const state = contexts[context];
  if (!state) return;

  const t   = getTheme(currentTheme);
  const len = state.profiles.length;
  const idx = state.profileIndex;

  function trunc(s, max) { return s.length > max ? s.slice(0, max - 1) + '\u2026' : s; }

  const doShowPrev = showPrevProfile && len > 1;
  const doShowNext = showNextProfile && len > 1;

  // Build ordered rows
  const rows = [];
  if (doShowPrev) {
    const p = state.profiles[(idx - 1 + len) % len];
    rows.push({ text: trunc(p.name, 8), size: 9, color: t.dim, bold: false });
  }
  rows.push({ text: trunc((state.profiles[idx] && state.profiles[idx].name) || '\u2014', 9), size: 15, color: t.primary, bold: true });
  if (doShowNext) {
    const p = state.profiles[(idx + 1) % len];
    rows.push({ text: trunc(p.name, 8), size: 9, color: t.dim, bold: false });
  }

  // Vertical area: leave room for label at top, small margin at bottom
  const areaTop    = showLabel ? 14 : 4;
  const areaBottom = 68;
  const sectionH   = (areaBottom - areaTop) / rows.length;

  const svgParts = [];
  rows.forEach((r, i) => {
    const center   = areaTop + sectionH * i + sectionH / 2;
    const baseline = Math.round(center + r.size * 0.36);
    svgParts.push(`<text x="36" y="${baseline}" font-family="sans-serif" font-size="${r.size}" font-weight="${r.bold ? 'bold' : 'normal'}" fill="${r.color}" text-anchor="middle">${escapeXml(r.text)}</text>`);
    if (i < rows.length - 1) {
      const sepY = Math.round(areaTop + sectionH * (i + 1));
      svgParts.push(`<line x1="8" y1="${sepY}" x2="64" y2="${sepY}" stroke="${t.sep}" stroke-width="1"/>`);
    }
  });

  send({ event: 'setTitle', context, payload: { title: '', target: 0 } });

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72">
    <rect width="72" height="72" fill="#0f0f19" rx="4"/>
    ${showLabel ? `<text x="36" y="9" font-family="sans-serif" font-size="8" font-weight="bold" fill="${t.dim}" text-anchor="middle">${escapeXml(labelText || 'PROFILE')}</text>` : ''}
    ${svgParts.join('\n    ')}
  </svg>`;

  const b64 = Buffer.from(svg).toString('base64');
  send({ event: 'setImage', context, payload: { image: 'data:image/svg+xml;base64,' + b64, target: 0 } });
}

/* ------------------------------------------------------------------ */
/*  Profile switching                                                   */
/* ------------------------------------------------------------------ */

function startSwitcher(context, msgDevice, settings) {
  const profiles    = loadProfiles();
  let currentUUID   = null;
  if (process.platform === 'win32') {
    const deviceModel = readCurrentDeviceModel();
    currentUUID = readCurrentProfileUUID(deviceModel);
  } else {
    const deviceId = readOpenDeckDeviceId();
    currentUUID = deviceId ? readOpenDeckCurrentProfile(deviceId) : null;
  }
  const found         = profiles.findIndex(p => p.uuid === currentUUID);
  const profileIndex  = found >= 0 ? found : 0;
  const switchDelay   = (settings && settings.switchDelay != null) ? Math.max(0, parseInt(settings.switchDelay, 10) || 0) : 1000;
  log(`startSwitcher ctx:${(context||'').slice(0,8)} device:${msgDevice} currentProfile:${currentUUID} index:${profileIndex} delay:${switchDelay}ms`);
  if (contexts[context] && contexts[context].switchTimer) clearTimeout(contexts[context].switchTimer);
  contexts[context] = { device: msgDevice, profiles, profileIndex, switchTimer: null, switchDelay };
  renderProfile(context);
}

function stepProfile(context, ticks, immediate = false) {
  const state = contexts[context];
  if (!state || !state.profiles.length) return;

  const len          = state.profiles.length;
  state.profileIndex = ((state.profileIndex + ticks) % len + len) % len;

  renderProfile(context);

  if (state.switchTimer) { clearTimeout(state.switchTimer); state.switchTimer = null; }

  if (immediate) {
    const profile = state.profiles[state.profileIndex];
    log(`[immediate] switching to profile: ${profile.name}`);
    switchToProfile(state.device, profile);
  } else {
    state.switchTimer = setTimeout(() => {
      state.switchTimer = null;
      const profile = state.profiles[state.profileIndex];
      log(`[debounce] switching to profile: ${profile.name}`);
      switchToProfile(state.device, profile);
    }, state.switchDelay != null ? state.switchDelay : 1000);
  }
}

function switchToProfile(device, profile) {
  if (process.platform !== 'win32') {
    // OpenDeck: send switchProfile via secondary WebSocket
    log('switchToProfile (WebSocket) device=' + device + ' profile=' + profile.name);
    if (altSocket && altSocket.readyState === 1) {
      altSocket.send(JSON.stringify({ event: 'switchProfile', device, profile: profile.name }));
    } else {
      log('[switchProfile] altSocket not ready, state=' + (altSocket ? altSocket.readyState : 'null'));
    }
    return;
  }
  // Windows: click the SDRadioButton via PowerShell UI Automation
  log('switchToProfile (PowerShell UI) name=' + profile.name);
  switchProfileViaPS(profile.name);
}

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
if (-not $btn) { Write-Error "Profile radio button '${safeName}' not found"; exit 1 }
$invoke = $btn.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
$invoke.Invoke()
Write-Host "Switched to profile: ${safeName}"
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

/* ------------------------------------------------------------------ */
/*  Message handler                                                     */
/* ------------------------------------------------------------------ */

function handleMessage(msg) {
  const { event, context } = msg;

  switch (event) {
    case 'willAppear': {
      const s = (msg.payload && msg.payload.settings) || {};
      if (s.debugLog  != null) { debugLog  = !!s.debugLog;  log('[debug] logging ' + (debugLog ? 'enabled' : 'disabled')); }
      if (s.showLabel       != null) showLabel       = !!s.showLabel;
      if (s.label_text      != null) labelText       = s.label_text;
      if (s.showPrev        != null) showPrevProfile = !!s.showPrev;
      if (s.showNext        != null) showNextProfile = !!s.showNext;
      if (s.theme           != null) currentTheme    = s.theme || DEFAULT_THEME;
      log(`[willAppear] ctx:${(context || '').slice(0, 8)}`);
      startSwitcher(context, msg.device, s);
      break;
    }

    case 'willDisappear':
      log(`[willDisappear] ctx:${(context || '').slice(0, 8)}`);
      if (contexts[context] && contexts[context].switchTimer) clearTimeout(contexts[context].switchTimer);
      delete contexts[context];
      break;

    case 'encoderRotate':
    case 'dialRotate':
      log(`[${event}] ctx:${(context || '').slice(0, 8)} ticks:${msg.payload.ticks || 1}`);
      if (contexts[context]) stepProfile(context, msg.payload.ticks || 1);
      else log(`[${event}] no state for ctx:${(context || '').slice(0, 8)}`);
      break;

    case 'encoderPress':
    case 'dialDown':
      log(`[${event}] ctx:${(context || '').slice(0, 8)}`);
      if (contexts[context]) stepProfile(context, 1);
      else log(`[${event}] no state for ctx:${(context || '').slice(0, 8)}`);
      break;

    case 'keyDown':
      log(`[keyDown] ctx:${(context || '').slice(0, 8)}`);
      if (contexts[context]) stepProfile(context, 1, true);
      else log(`[keyDown] no state for ctx:${(context || '').slice(0, 8)}`);
      break;

    case 'didReceiveSettings': {
      const s = (msg.payload && msg.payload.settings) || {};
      if (s.debugLog  != null) { debugLog  = !!s.debugLog;  log('[debug] logging ' + (debugLog ? 'enabled' : 'disabled')); }
      if (s.showLabel       != null) showLabel       = !!s.showLabel;
      if (s.label_text      != null) labelText       = s.label_text;
      if (s.showPrev        != null) showPrevProfile = !!s.showPrev;
      if (s.showNext        != null) showNextProfile = !!s.showNext;
      if (s.theme           != null) currentTheme    = s.theme || DEFAULT_THEME;
      if (contexts[context]) {
        if (s.switchDelay != null) contexts[context].switchDelay = Math.max(0, parseInt(s.switchDelay, 10) || 0);
        startSwitcher(context, contexts[context].device, s);
      }
      break;
    }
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
