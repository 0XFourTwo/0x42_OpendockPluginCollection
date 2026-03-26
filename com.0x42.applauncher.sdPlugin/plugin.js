'use strict';

const os   = require('os');  // used by discoverAppsLinux / readOpenDeckDeviceId
const fs   = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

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

let debugLog = false;

function log(msg) {
  console.log('[AppLauncher]', msg);
  if (!debugLog) return;
  try { fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${msg}\n`); } catch (_) {}
}

/* ------------------------------------------------------------------ */
/*  WebSocket                                                           */
/* ------------------------------------------------------------------ */

let WS = null, socket = null, altSocket = null;
try { const m = require('ws'); WS = m.WebSocket || m; } catch (_) {}

/* ------------------------------------------------------------------ */
/*  OpenDeck profile helpers (Linux)                                    */
/* ------------------------------------------------------------------ */

const OD_PROFILES_DIR = path.join(os.homedir(), '.config', 'opendeck', 'profiles');

function readOpenDeckDeviceId() {
  try {
    return fs.readdirSync(OD_PROFILES_DIR).find(e => {
      try { return fs.statSync(path.join(OD_PROFILES_DIR, e)).isDirectory(); } catch { return false; }
    }) || null;
  } catch (_) { return null; }
}

function readOpenDeckCurrentProfile(deviceId) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(OD_PROFILES_DIR, deviceId + '.json'), 'utf8'));
    return data.selected_profile || null;
  } catch (_) { return null; }
}

function discoverProfiles() {
  // Windows / StreamDock
  if (process.platform === 'win32') {
    try {
      const APPDATA      = process.env.APPDATA || os.homedir();
      const profilesDir  = path.join(APPDATA, 'HotSpot', 'StreamDock', 'profiles');
      const configIni    = path.join(APPDATA, 'HotSpot', 'StreamDock', 'config', 'StreamDockConfig.ini');

      // Read current device model from ini
      let deviceModel = null;
      try {
        const lines = fs.readFileSync(configIni, 'utf8').split(/\r?\n/);
        let inSection = false;
        for (const line of lines) {
          if (line.trim() === '[StreamDockCurrentDevice]') { inSection = true; continue; }
          if (inSection) {
            if (line.startsWith('[')) break;
            const m = line.match(/^Device=(.+)/);
            if (m) { deviceModel = m[1].trim(); break; }
          }
        }
      } catch (_) {}

      const names = [];
      for (const entry of fs.readdirSync(profilesDir)) {
        if (!entry.endsWith('.sdProfile')) continue;
        try {
          const data = JSON.parse(fs.readFileSync(path.join(profilesDir, entry, 'manifest.json'), 'utf8'));
          if (deviceModel && data.DeviceUUID !== deviceModel) continue;
          if (data.Name) names.push(data.Name);
        } catch (_) {}
      }
      return names.sort((a, b) => a.localeCompare(b));
    } catch (_) { return []; }
  }

  // OpenDeck (Linux / macOS)
  try {
    const deviceId = readOpenDeckDeviceId();
    if (!deviceId) return [];
    return fs.readdirSync(path.join(OD_PROFILES_DIR, deviceId))
      .filter(f => f.endsWith('.json'))
      .map(f => f.slice(0, -5))
      .sort((a, b) => a.localeCompare(b));
  } catch (_) { return []; }
}

/* ------------------------------------------------------------------ */
/*  Quick picks — loaded from quickpicks.conf at startup               */
/* ------------------------------------------------------------------ */

const PLATFORM_LETTER = process.platform === 'win32' ? 'W' : process.platform === 'darwin' ? 'M' : 'L';

function loadQuickPicks() {
  const confPath = path.join(__dirname, 'quickpicks.conf');
  try {
    const lines = fs.readFileSync(confPath, 'utf8').split('\n');
    const picks = [];
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#') || line.startsWith('/')) continue;
      const parts = line.split('|').map(s => s.trim());
      if (parts.length < 2 || !parts[0] || !parts[1]) continue;
      const os = parts[3] || '';
      if (os && !os.toUpperCase().includes(PLATFORM_LETTER)) continue;
      picks.push({ label: parts[0], command: parts[1], icon: parts[2] || '' });
    }
    log(`Loaded ${picks.length} quick picks for platform=${process.platform} (${PLATFORM_LETTER})`);
    return picks;
  } catch (e) {
    log('Could not load quickpicks.conf: ' + e.message);
    return [];
  }
}

const quickPicks = loadQuickPicks();

/* ------------------------------------------------------------------ */
/*  Per-context state                                                   */
/* ------------------------------------------------------------------ */

// context → { settings }
const contexts = {};

/* ------------------------------------------------------------------ */
/*  App discovery — Linux (.desktop files)                             */
/* ------------------------------------------------------------------ */

function parseDesktopFile(filePath) {
  try {
    const lines = fs.readFileSync(filePath, 'utf8').split('\n');
    let inEntry = false;
    const e = {};
    for (const line of lines) {
      if (line.trim() === '[Desktop Entry]') { inEntry = true; continue; }
      if (line.startsWith('[') && inEntry) break;
      if (!inEntry) continue;
      const m = line.match(/^([\w-]+)=(.*)/);
      if (m) e[m[1]] = m[2].trim();
    }
    if (e.Type !== 'Application') return null;
    if (e.Hidden === 'true' || e.NoDisplay === 'true') return null;
    if (!e.Name || !e.Exec) return null;
    // Strip field codes (%f, %F, %u, %U, etc.)
    const exec = e.Exec.replace(/%[a-zA-Z%]/g, '').replace(/\s+/g, ' ').trim();
    return { name: e.Name, exec, icon: e.Icon || null };
  } catch (_) { return null; }
}

function discoverAppsLinux() {
  const dirs = [
    '/usr/share/applications',
    path.join(os.homedir(), '.local/share/applications'),
  ];
  const apps = [], seen = new Set();
  for (const dir of dirs) {
    try {
      for (const file of fs.readdirSync(dir)) {
        if (!file.endsWith('.desktop')) continue;
        const app = parseDesktopFile(path.join(dir, file));
        if (app && !seen.has(app.name)) { seen.add(app.name); apps.push(app); }
      }
    } catch (_) {}
  }
  return apps.sort((a, b) => a.name.localeCompare(b.name));
}

/* ------------------------------------------------------------------ */
/*  App discovery — Windows (.lnk via PowerShell)                     */
/* ------------------------------------------------------------------ */

function discoverAppsWindows() {
  const startDirs = [
    path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
  ].filter(d => { try { return fs.statSync(d).isDirectory(); } catch { return false; } });

  if (!startDirs.length) return [];

  const dirList = startDirs.map(d => `'${d.replace(/'/g, "''")}'`).join(',');
  const ps = `
$shell = New-Object -ComObject WScript.Shell
$results = @()
foreach ($dir in @(${dirList})) {
  Get-ChildItem -Path $dir -Recurse -Filter '*.lnk' -ErrorAction SilentlyContinue | ForEach-Object {
    try {
      $lnk = $shell.CreateShortcut($_.FullName)
      if ($lnk.TargetPath -and $lnk.TargetPath -ne '') {
        $results += [PSCustomObject]@{ name = $_.BaseName; exec = $lnk.TargetPath; icon = $lnk.TargetPath }
      }
    } catch {}
  }
}
$results | ConvertTo-Json -Compress
`;
  try {
    const r = spawnSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8', timeout: 10000 });
    if (r.status === 0 && r.stdout.trim()) {
      const data = JSON.parse(r.stdout.trim());
      const arr  = Array.isArray(data) ? data : [data];
      return arr.filter(a => a && a.name && a.exec)
                .sort((a, b) => a.name.localeCompare(b.name));
    }
  } catch (e) { log('discoverAppsWindows error: ' + e.message); }
  return [];
}

function discoverApps() {
  log('Discovering apps, platform=' + process.platform);
  const apps = process.platform === 'win32' ? discoverAppsWindows() : discoverAppsLinux();
  log(`Found ${apps.length} apps`);
  return apps;
}

/* ------------------------------------------------------------------ */
/*  Icon loading — local files only (.png / .jpg / .gif)               */
/* ------------------------------------------------------------------ */

function getAppIconData(iconName) {
  if (!iconName) return null;

  const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.gif', '.svg'];
  const hasExt     = IMAGE_EXTS.some(e => iconName.toLowerCase().endsWith(e));
  const localDirs  = [path.join(__dirname, 'images'), __dirname];

  // Absolute path — load image directly, or extract from exe on Windows
  if (path.isAbsolute(iconName)) {
    if (!hasExt) {
      // On Windows allow .exe paths for icon extraction
      if (process.platform === 'win32' && iconName.toLowerCase().endsWith('.exe')) {
        return findSystemIcon(iconName);
      }
      log(`Absolute icon "${iconName}" has no image extension — skipping`);
      return null;
    }
    if (!fs.existsSync(iconName)) { log('Icon not found: ' + iconName); return null; }
    return loadIconFile(iconName);
  }

  // 1. Search plugin images/ then root (exact match or try all extensions)
  const base = path.basename(iconName);
  for (const dir of localDirs) {
    if (hasExt) {
      const p = path.join(dir, base);
      if (fs.existsSync(p)) { log('Icon found (local): ' + p); return loadIconFile(p); }
    } else {
      for (const ext of IMAGE_EXTS) {
        const p = path.join(dir, base + ext);
        if (fs.existsSync(p)) { log('Icon found (local): ' + p); return loadIconFile(p); }
      }
    }
  }

  // 2. Fall back to system icon — only for names without explicit extension
  if (!hasExt) {
    if (process.platform === 'win32') {
      // Resolve icon name (e.g. "google-chrome") to an exe path, then extract icon
      const exePath = resolveWindowsCommand(iconName);
      if (exePath && fs.existsSync(exePath)) {
        const data = findSystemIcon(exePath);
        if (data) { log('Icon found (win exe): ' + exePath); return data; }
      }
    } else {
      const sysPath = findSystemIcon(iconName);
      if (sysPath) { log('Icon found (system): ' + sysPath); return loadIconFile(sysPath); }
    }
  }

  log(`Icon "${iconName}" not found`);
  return null;
}

function findSystemIcon(name) {
  if (process.platform === 'linux') {
    const ICON_DIRS = [
      '/usr/share/icons/hicolor/48x48/apps',
      '/usr/share/icons/hicolor/64x64/apps',
      '/usr/share/icons/hicolor/128x128/apps',
      '/usr/share/icons/hicolor/256x256/apps',
      '/usr/share/icons/hicolor/scalable/apps',
      '/usr/share/pixmaps',
      path.join(os.homedir(), '.local/share/icons/hicolor/48x48/apps'),
      path.join(os.homedir(), '.local/share/icons/hicolor/scalable/apps'),
      path.join(os.homedir(), '.local/share/icons'),
    ];
    for (const dir of ICON_DIRS) {
      for (const ext of ['.png', '.svg']) {
        const p = path.join(dir, name + ext);
        if (fs.existsSync(p)) return p;
      }
    }
    return null;
  }

  if (process.platform === 'win32') {
    // name is the exe path (set by discoverAppsWindows). Extract the associated icon via PowerShell.
    if (!name.toLowerCase().endsWith('.exe')) return null;
    if (!fs.existsSync(name)) return null;
    const escaped = name.replace(/'/g, "''");
    const ps = `Add-Type -AssemblyName System.Drawing
# Try 256x256 first (most modern apps include it), fall back to associated icon
try { $src = New-Object System.Drawing.Icon('${escaped}', 256, 256) } catch { $src = $null }
if (-not $src -or $src.Width -le 32) {
  if ($src) { $src.Dispose() }
  $src = [System.Drawing.Icon]::ExtractAssociatedIcon('${escaped}')
}
$bmp = New-Object System.Drawing.Bitmap(72, 72)
$g   = [System.Drawing.Graphics]::FromImage($bmp)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.SmoothingMode     = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$g.DrawIcon($src, [System.Drawing.Rectangle]::new(0, 0, 72, 72))
$g.Dispose(); $src.Dispose()
$ms = New-Object System.IO.MemoryStream
$bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
[Convert]::ToBase64String($ms.ToArray())`;
    try {
      const r = spawnSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8', timeout: 8000 });
      if (r.status === 0 && r.stdout.trim()) return 'data:image/png;base64,' + r.stdout.trim();
    } catch (e) { log('Win icon extract error: ' + e.message); }
    return null;
  }

  if (process.platform === 'darwin') {
    // Check common macOS app icon locations
    const appDirs = ['/Applications', path.join(os.homedir(), 'Applications')];
    for (const appDir of appDirs) {
      try {
        for (const entry of fs.readdirSync(appDir)) {
          if (!entry.endsWith('.app')) continue;
          const resources = path.join(appDir, entry, 'Contents', 'Resources');
          if (!fs.existsSync(resources)) continue;
          // Match app name loosely against icon name
          const appBase = entry.replace(/\.app$/, '').toLowerCase().replace(/\s+/g, '-');
          if (appBase !== name.toLowerCase() && !appBase.includes(name.toLowerCase())) continue;
          for (const f of fs.readdirSync(resources)) {
            if (f.endsWith('.png')) return path.join(resources, f);
          }
        }
      } catch (_) {}
    }
    return null;
  }

  return null;
}

function loadIconFile(iconPath) {
  try {
    const data = fs.readFileSync(iconPath);
    const ext  = path.extname(iconPath).toLowerCase().slice(1);
    const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg'
               : ext === 'gif'                   ? 'image/gif'
               : ext === 'svg'                   ? 'image/svg+xml'
               :                                   'image/png';
    return `data:${mime};base64,${data.toString('base64')}`;
  } catch (_) { return null; }
}

/* ------------------------------------------------------------------ */
/*  Button rendering                                                    */
/* ------------------------------------------------------------------ */

function escapeXml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderButton(context) {
  const state = contexts[context];
  if (!state) return;

  const s         = state.settings;
  const t         = getTheme(s.theme);
  const showLabel = !!s.show_label;
  const labelText = (s.app_name || s.command || '').trim();
  const disp      = labelText.length > 9 ? labelText.slice(0, 8) + '\u2026' : labelText;
  const labelEl   = showLabel && labelText
    ? `<text x="36" y="66" font-family="sans-serif" font-size="9" fill="#aaaaaa" text-anchor="middle">${escapeXml(disp)}</text>`
    : '';

  // Raster images (PNG/JPG/GIF) must be sent directly — Chromium blocks nested
  // data URIs inside an SVG that is itself loaded as a data URI.
  if (s.icon_data && !s.icon_data.startsWith('data:image/svg+xml')) {
    send({ event: 'setTitle', context, payload: { title: showLabel ? disp : '', target: 0 } });
    send({ event: 'setImage', context, payload: { image: s.icon_data, target: 0 } });
    return;
  }

  send({ event: 'setTitle', context, payload: { title: '', target: 0 } });

  let inner;
  if (s.icon_data && s.icon_data.startsWith('data:image/svg+xml;base64,')) {
    const imgY = showLabel ? 5 : 12;
    try {
      const svgStr  = Buffer.from(s.icon_data.slice('data:image/svg+xml;base64,'.length), 'base64').toString('utf8');
      const vbMatch = svgStr.match(/viewBox="([^"]+)"/);
      const vb      = vbMatch ? vbMatch[1] : '0 0 24 24';
      const content = svgStr.replace(/<\?xml[^>]*\?>/g, '').replace(/<svg[^>]*>/i, '').replace(/<\/svg>\s*$/i, '');
      inner = `<svg x="12" y="${imgY}" width="48" height="48" viewBox="${vb}" xmlns="http://www.w3.org/2000/svg">${content}</svg>
  ${labelEl}`;
    } catch (_) {
      inner = `<image href="${escapeXml(s.icon_data)}" x="12" y="${imgY}" width="48" height="48"/>
  ${labelEl}`;
    }
  } else {
    // Placeholder: launch arrow + name
    inner = `<polygon points="22,18 22,54 54,36" fill="${t.primary}" opacity="0.85"/>
  ${labelEl}`;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72">
  <rect width="72" height="72" fill="#0f0f19" rx="4"/>
  ${inner}
</svg>`;

  const b64 = Buffer.from(svg).toString('base64');
  send({ event: 'setImage', context, payload: { image: 'data:image/svg+xml;base64,' + b64, target: 0 } });
}

/* ------------------------------------------------------------------ */
/*  Windows command resolver                                            */
/* ------------------------------------------------------------------ */

// Maps common Linux/cross-platform command names to Windows exe names
const LINUX_TO_WIN_EXE = {
  'google-chrome': 'chrome.exe', 'chrome': 'chrome.exe',
  'chromium-browser': 'chrome.exe', 'chromium': 'chrome.exe',
  'firefox': 'firefox.exe',
  'brave-browser': 'brave.exe', 'brave': 'brave.exe',
  'steam': 'steam.exe',
  'vlc': 'vlc.exe',
  'gimp': 'gimp.exe',
  'gimp-2.10': 'gimp.exe',
  'code': 'code.exe', 'vscode': 'code.exe',
  'gnome-terminal': 'wt.exe',
  'xterm': 'cmd.exe',
  'spotify': 'spotify.exe',
  'discord': 'discord.exe',
  'slack': 'slack.exe',
  'zoom': 'zoom.exe',
  'obs': 'obs64.exe',
};

function resolveWindowsCommand(name) {
  const exeName = LINUX_TO_WIN_EXE[name.toLowerCase()] || (name.endsWith('.exe') ? name : name + '.exe');

  // 1. Query Windows App Paths registry (where ShellExecute looks)
  const ps = `$p = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${exeName}' -ErrorAction SilentlyContinue; if ($p) { $p.'(default)' }`;
  try {
    const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps], { encoding: 'utf8', timeout: 4000 });
    const out = r.stdout && r.stdout.trim();
    if (r.status === 0 && out && fs.existsSync(out)) { log(`Resolved '${name}' via App Paths: ${out}`); return out; }
  } catch (_) {}

  // 2. where.exe fallback
  try {
    const r = spawnSync('where.exe', [exeName], { encoding: 'utf8', timeout: 3000 });
    const out = r.stdout && r.stdout.trim().split('\n')[0].trim();
    if (r.status === 0 && out && fs.existsSync(out)) { log(`Resolved '${name}' via where: ${out}`); return out; }
  } catch (_) {}

  log(`Could not resolve '${name}' on Windows, using as-is`);
  return name;
}

/* ------------------------------------------------------------------ */
/*  Launch                                                              */
/* ------------------------------------------------------------------ */

function launchApp(context) {
  const state = contexts[context];
  if (!state || !state.settings.command) { log('No command configured'); return; }

  const cmd = state.settings.command.trim();
  log('Launching: ' + cmd);

  const device   = state.device;
  const deviceId = process.platform !== 'win32' ? readOpenDeckDeviceId() : null;

  // If a target profile is configured, switch to it; otherwise restore the current one
  const switchProfile = (state.settings.switch_profile || '').trim();
  const profile = switchProfile
    ? switchProfile
    : (deviceId ? readOpenDeckCurrentProfile(deviceId) : null);

  let child;
  if (process.platform === 'win32') {
    let exe, args;
    if (cmd.startsWith('"')) {
      // Already quoted: "C:\path with spaces\app.exe" [args...]
      const m = cmd.match(/^"([^"]+)"(.*)/);
      exe  = m ? m[1] : cmd;
      args = m && m[2].trim() ? m[2].trim().match(/(?:[^\s"]+|"[^"]*")+/g) || [] : [];
    } else {
      // Unquoted: join tokens until we find an existing file on disk (handles spaces in paths)
      const tokens = cmd.split(' ');
      exe  = tokens[0];
      args = tokens.slice(1);
      for (let i = tokens.length; i > 1; i--) {
        const candidate = tokens.slice(0, i).join(' ');
        if (fs.existsSync(candidate)) { exe = candidate; args = tokens.slice(i); break; }
      }
    }
    // If exe is a bare name (no path) that doesn't exist, resolve via App Paths registry or where.exe
    if (!exe.includes('\\') && !exe.includes('/') && !fs.existsSync(exe)) {
      exe = resolveWindowsCommand(exe);
    }
    child = spawn(exe, args, { detached: true, stdio: 'ignore' });
  } else {
    // On Linux/macOS split into executable + args, respecting quoted segments
    const parts = cmd.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
    if (!parts.length) { log('Empty command after parse'); return; }
    const exe  = parts[0].replace(/^["']|["']$/g, '');
    const args = parts.slice(1).map(p => p.replace(/^["']|["']$/g, ''));
    child = spawn(exe, args, { detached: true, stdio: 'ignore' });
  }
  child.unref();
  child.on('error', e => log('Launch error: ' + e.message));

  // Send immediately, then watch for any auto-switch and correct it
  if (profile && device && deviceId) {
    const jsonFile = path.join(OD_PROFILES_DIR, deviceId + '.json');
    const restore  = () => {
      if (altSocket && altSocket.readyState === 1) {
        altSocket.send(JSON.stringify({ event: 'switchProfile', device, profile }));
      }
    };

    // Immediate send — try to pre-empt OpenDeck's auto-switch before the app gains focus
    restore();

    // File watcher — reacts the instant OpenDeck writes a new selected_profile
    let watcher = null;
    try {
      watcher = fs.watch(jsonFile, () => {
        restore();
        if (watcher) { watcher.close(); watcher = null; }
      });
      setTimeout(() => { if (watcher) { watcher.close(); watcher = null; } }, 3000);
    } catch (e) {
      log('fs.watch failed (' + e.message + '), falling back to timeouts');
      setTimeout(restore, 150);
      setTimeout(restore, 600);
    }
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
      if (settings.debugLog != null) { debugLog = !!settings.debugLog; }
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
      if (state.settings.debugLog != null) { debugLog = !!state.settings.debugLog; }
      renderButton(context);
      break;
    }

    case 'keyDown':
      launchApp(context);
      break;

    case 'sendToPlugin': {
      const payload = msg.payload || {};

      if (payload.type === 'getQuickPicks') {
        send({ event: 'sendToPropertyInspector', context, payload: { type: 'quickPicks', picks: quickPicks } });
      }

      if (payload.type === 'discoverApps') {
        const apps = discoverApps();
        send({ event: 'sendToPropertyInspector', context, payload: { type: 'apps', apps } });
      }

      if (payload.type === 'getAppIcon') {
        const iconData = getAppIconData(payload.icon);
        send({ event: 'sendToPropertyInspector', context, payload: { type: 'appIcon', iconData } });
      }

      if (payload.type === 'discoverProfiles') {
        const profiles = discoverProfiles();
        log(`Discovered profiles: ${profiles.join(', ')}`);
        send({ event: 'sendToPropertyInspector', context, payload: { type: 'profiles', profiles } });
      }

      break;
    }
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
  log(`[WS] connecting ws://127.0.0.1:${port}`);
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
