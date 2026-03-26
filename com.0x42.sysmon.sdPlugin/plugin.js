'use strict';

const os   = require('os');
const fs   = require('fs');
const path = require('path');
const { execSync, spawnSync } = require('child_process');

/* ------------------------------------------------------------------ */
/*  Logging                                                             */
/* ------------------------------------------------------------------ */

const LOG_DIR  = path.join(__dirname, 'log');
const LOG_FILE = path.join(LOG_DIR, 'debug.log');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

let debugLog = false;

function log(msg) {
  console.log('[SysMonitor]', msg);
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

const DEFAULT_CYCLE_S   = 5; // how long each stat is displayed before advancing
const DEFAULT_REFRESH_S = 2; // how often the displayed stat's data is re-read
// Stat IDs and the data source each one reads
const ALL_STATS = ['cpu', 'ram', 'disk', 'net', 'gpu'];

function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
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
/*  Per-context state                                                   */
/* ------------------------------------------------------------------ */

// context → { statIndex, cycleTimer, refreshTimer, cycleInterval, refreshInterval, stats[] }
const contexts = {};

/* ------------------------------------------------------------------ */
/*  CPU sampling state  (/proc/stat via os.cpus())                     */
/* ------------------------------------------------------------------ */

let prevCpus    = os.cpus();

function sampleCpu() {
  const curr = os.cpus();
  let totalDiff = 0, idleDiff = 0;
  curr.forEach((cpu, i) => {
    const prev      = prevCpus[i];
    const currTotal = Object.values(cpu.times).reduce((a, b) => a + b, 0);
    const prevTotal = Object.values(prev.times).reduce((a, b) => a + b, 0);
    totalDiff += currTotal - prevTotal;
    idleDiff  += cpu.times.idle - prev.times.idle;
  });
  prevCpus = curr;
  return totalDiff === 0 ? 0 : Math.round((1 - idleDiff / totalDiff) * 100);
}

/* ------------------------------------------------------------------ */
/*  RAM  (/proc/meminfo via os.freemem / os.totalmem)                  */
/* ------------------------------------------------------------------ */

function getMemInfo() {
  const total   = os.totalmem();
  const free    = os.freemem();
  const used    = total - free;
  const pct     = Math.round(used / total * 100);
  const usedGB  = (used  / 1073741824).toFixed(1);
  const totalGB = (total / 1073741824).toFixed(1);
  return { pct, usedGB, totalGB };
}

/* ------------------------------------------------------------------ */
/*  Disk                                                               */
/* ------------------------------------------------------------------ */

// drive: Windows drive letter e.g. 'C', or Linux mount path e.g. '/home'
function getDiskInfo(drive) {
  try {
    if (process.platform === 'win32') {
      const letter = (drive || process.env.SYSTEMDRIVE || 'C').replace(/[:\\/]/g, '');
      const st      = fs.statfsSync(letter + ':/');
      const total   = st.blocks * st.bsize;
      const free    = st.bavail * st.bsize;
      const used    = total - free;
      const pct     = Math.round(used / total * 100);
      const usedGB  = (used  / 1073741824).toFixed(0);
      const totalGB = (total / 1073741824).toFixed(0);
      return { pct, usedGB, totalGB };
    }
    const mount = drive || '/';
    const r = spawnSync('df', ['-k', mount, '--output=pcent,used,size'], { timeout: 2000, encoding: 'utf8' });
    if (r.status !== 0 || !r.stdout) return null;
    const out   = r.stdout.trim();
    const parts = out.split('\n')[1].trim().split(/\s+/);
    const pct     = parseInt(parts[0]);
    const usedGB  = (parseInt(parts[1]) / 1048576).toFixed(0);
    const totalGB = (parseInt(parts[2]) / 1048576).toFixed(0);
    return { pct, usedGB, totalGB };
  } catch { return null; }
}

/* ------------------------------------------------------------------ */
/*  GPU  (/sys/class/drm — amdgpu/i915/xe; nvidia-smi as fallback)    */
/*                                                                     */
/*  gpu_busy_percent is a standard DRM sysfs interface exposed by      */
/*  amdgpu (Radeon), i915 and xe (Intel Arc/integrated), and others.  */
/*  NVIDIA's proprietary driver does not use DRM sysfs, so we fall    */
/*  back to nvidia-smi if no DRM card exposes gpu_busy_percent.       */
/* ------------------------------------------------------------------ */

// Detected at startup: { type:'drm', busyPath, tempPath, vramUsedPath, vramTotalPath }
//                   or { type:'nvidia' }
//                   or null
let gpuBackend = null;

function detectGpu() {
  // Primary: scan DRM cards for gpu_busy_percent (AMD, Intel Arc, Intel integrated)
  try {
    const cards = fs.readdirSync('/sys/class/drm').filter(c => /^card\d+$/.test(c));
    for (const card of cards) {
      const busyPath = `/sys/class/drm/${card}/device/gpu_busy_percent`;
      if (!fs.existsSync(busyPath)) continue;

      // Find hwmon linked from this device (gives temp, fan, power)
      let tempPath = null;
      const hwmonDir = `/sys/class/drm/${card}/device/hwmon`;
      if (fs.existsSync(hwmonDir)) {
        const entries = fs.readdirSync(hwmonDir);
        if (entries.length > 0) {
          const hwmon = `/sys/class/hwmon/${entries[0]}`;
          const t1 = `${hwmon}/temp1_input`;
          if (fs.existsSync(t1)) tempPath = t1;
        }
      }

      // VRAM — available on discrete GPUs (AMD, Intel Arc); absent on integrated
      const vramUsedPath  = `/sys/class/drm/${card}/device/mem_info_vram_used`;
      const vramTotalPath = `/sys/class/drm/${card}/device/mem_info_vram_total`;

      gpuBackend = {
        type: 'drm', card,
        busyPath, tempPath,
        vramUsedPath:  fs.existsSync(vramUsedPath)  ? vramUsedPath  : null,
        vramTotalPath: fs.existsSync(vramTotalPath) ? vramTotalPath : null,
      };
      log('GPU: DRM sysfs detected at ' + card);
      return;
    }
  } catch (_) {}

  // Fallback: NVIDIA proprietary driver via nvidia-smi
  try {
    execSync('nvidia-smi --query-gpu=name --format=csv,noheader', { timeout: 3000 });
    gpuBackend = { type: 'nvidia' };
    log('GPU: NVIDIA detected via nvidia-smi');
    return;
  } catch (_) {}

  log('GPU: no supported GPU detected');
}

detectGpu();

function getGpuInfo() {
  if (!gpuBackend) return null;

  if (gpuBackend.type === 'nvidia') {
    try {
      const out  = execSync(
        'nvidia-smi --query-gpu=utilization.gpu,temperature.gpu,memory.used,memory.total --format=csv,noheader,nounits',
        { timeout: 2000 }
      ).toString().trim();
      const [util, temp, memUsed, memTotal] = out.split(',').map(s => parseFloat(s.trim()));
      return {
        pct:          Math.round(util),
        temp:         Math.round(temp),
        vramUsedGB:   (memUsed  / 1024).toFixed(1),
        vramTotalGB:  (memTotal / 1024).toFixed(1),
      };
    } catch { return null; }
  }

  // DRM sysfs (AMD Radeon, Intel Arc, Intel integrated, ...)
  const g = gpuBackend;
  try {
    const pct  = parseInt(fs.readFileSync(g.busyPath, 'utf8'));
    const temp = g.tempPath
      ? Math.round(parseInt(fs.readFileSync(g.tempPath, 'utf8')) / 1000)
      : null;
    const vramUsedGB = g.vramUsedPath
      ? (parseInt(fs.readFileSync(g.vramUsedPath,  'utf8')) / 1073741824).toFixed(1)
      : null;
    const vramTotalGB = g.vramTotalPath
      ? (parseInt(fs.readFileSync(g.vramTotalPath, 'utf8')) / 1073741824).toFixed(1)
      : null;
    return { pct, temp, vramUsedGB, vramTotalGB };
  } catch { return null; }
}

/* ------------------------------------------------------------------ */
/*  Network                                                            */
/* ------------------------------------------------------------------ */

// Per-interface sample state: key → { bytes: {rx,tx}, time }
const prevNetState = new Map();

// iface: exact adapter name e.g. 'Ethernet', or null for aggregate of all
function readRawNet(iface) {
  if (iface && !/^[\w\s().:-]+$/.test(iface)) return null;
  const safeIface = (iface || '').replace(/'/g, "''");
  try {
    if (process.platform === 'win32') {
      let ps;
      if (iface) {
        ps = `$s=Get-NetAdapterStatistics -Name '${safeIface}' -ErrorAction SilentlyContinue;` +
             `if ($s) { Write-Output "$($s.ReceivedBytes) $($s.SentBytes)" } else { Write-Output "" }`;
      } else {
        ps = `$s=Get-NetAdapterStatistics|Where-Object{$_.ReceivedBytes -gt 0};` +
             `$rx=($s|Measure-Object ReceivedBytes -Sum).Sum;` +
             `$tx=($s|Measure-Object SentBytes -Sum).Sum;` +
             `Write-Output "$rx $tx"`;
      }
      const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps],
                          { encoding: 'utf8', timeout: 4000 });
      if (r.status === 0 && r.stdout.trim()) {
        const [rx, tx] = r.stdout.trim().split(/\s+/).map(Number);
        if (!isNaN(rx) && !isNaN(tx)) return { rx, tx };
      }
      return null;
    }
    const lines = fs.readFileSync('/proc/net/dev', 'utf8').split('\n').slice(2);
    let rx = 0, tx = 0;
    for (const line of lines) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 10) continue;
      const name = parts[0].replace(':', '');
      if (iface ? name !== iface : (name === 'lo' || name.startsWith('docker') || name.startsWith('veth'))) continue;
      rx += parseInt(parts[1]) || 0;
      tx += parseInt(parts[9]) || 0;
    }
    return { rx, tx };
  } catch { return null; }
}

function getNetInfo(iface) {
  const key  = iface || '__all__';
  const curr = readRawNet(iface);
  const now  = Date.now();
  const prev = prevNetState.get(key);
  prevNetState.set(key, { bytes: curr, time: now });
  if (!curr || !prev || !prev.bytes) return null;
  const dt    = Math.max(0.1, (now - prev.time) / 1000);
  const txBps = Math.max(0, (curr.tx - prev.bytes.tx) / dt);
  const rxBps = Math.max(0, (curr.rx - prev.bytes.rx) / dt);
  return { txBps, rxBps };
}

// Get the IPv4 address for a named interface (uses Node os.networkInterfaces — no subprocess)
function getNetIp(iface) {
  if (!iface) return null;
  try {
    const addrs = os.networkInterfaces()[iface] || [];
    const v4 = addrs.find(a => a.family === 'IPv4' && !a.internal);
    return v4 ? v4.address : null;
  } catch { return null; }
}

function formatRate(bps) {
  if (bps < 1024)    return bps.toFixed(0)          + ' B/s';
  if (bps < 1048576) return (bps / 1024).toFixed(0) + ' KB/s';
  return (bps / 1048576).toFixed(1) + ' MB/s';
}

/* ------------------------------------------------------------------ */
/*  Display helpers                                                     */
/* ------------------------------------------------------------------ */

function usageColor(pct, theme) {
  const t = getTheme(theme);
  if (pct >= 85) return '#FF5555';  // keep red for critical (semantic)
  if (pct >= 60) return t.dim;       // dim shade for warning
  return t.primary;                  // primary for normal
}

function renderStat(context, statName) {
  // statName may be 'cpu', 'ram', 'gpu', 'disk', 'disk:C', 'net', 'net:Ethernet', etc.
  const colon     = statName.indexOf(':');
  const statType  = colon >= 0 ? statName.slice(0, colon) : statName;
  const statParam = colon >= 0 ? statName.slice(colon + 1) : null;

  const ctx        = contexts[context] || {};
  const ctxTheme   = (ctx && ctx.theme) || DEFAULT_THEME;
  const showLabel  = ctx.showLabel;
  const customLabel = (ctx.labelText || '').trim();
  let label, main, sub, color, extraLines = null;

  switch (statType) {
    case 'cpu': {
      const pct  = sampleCpu();
      color = usageColor(pct, ctxTheme);
      label = 'CPU';
      main  = pct + '%';
      sub   = process.platform === 'win32'
        ? os.cpus().length + ' cores'
        : 'load ' + os.loadavg()[0].toFixed(2);
      break;
    }
    case 'ram': {
      const { pct, usedGB, totalGB } = getMemInfo();
      color = usageColor(pct, ctxTheme);
      label = 'RAM';
      main  = pct + '%';
      sub   = usedGB + '/' + totalGB + ' GB';
      break;
    }
    case 'disk': {
      const info       = getDiskInfo(statParam);
      const driveLetter = statParam
        ? statParam.replace(/[:\\/]/g, '').toUpperCase()
        : (process.platform === 'win32'
            ? (process.env.SYSTEMDRIVE || 'C').replace(':', '')
            : null);
      label = driveLetter ? 'DISK ' + driveLetter + ':' : 'DISK';
      if (!info) { main = 'N/A'; sub = ''; color = '#445566'; break; }
      color = usageColor(info.pct, ctxTheme);
      main  = info.pct + '%';
      sub   = info.usedGB + '/' + info.totalGB + ' GB';
      break;
    }
    case 'net': {
      const info = getNetInfo(statParam);
      const ip   = getNetIp(statParam);
      const ctxTheme2 = ctxTheme; // already available
      color = getTheme(ctxTheme2).primary;
      if (!info) {
        // 4-line layout even while waiting for first sample
        extraLines = [
          { y: 16, size: 9,  text: statParam ? 'NET ' + statParam : 'NET' },
          { y: 32, size: 11, text: '\u2191 ...' },
          { y: 48, size: 11, text: '\u2193 ...' },
          { y: 63, size: 9,  text: ip || '' },
        ];
      } else {
        extraLines = [
          { y: 16, size: 9,  text: statParam ? 'NET ' + statParam : 'NET' },
          { y: 32, size: 11, text: '\u2191 ' + formatRate(info.txBps) },
          { y: 48, size: 11, text: '\u2193 ' + formatRate(info.rxBps) },
          { y: 63, size: 9,  text: ip || '' },
        ];
      }
      break;
    }
    case 'gpu': {
      const info = getGpuInfo();
      if (!info) { label = 'GPU'; main = 'N/A'; sub = ''; color = '#445566'; break; }
      color = usageColor(info.pct, ctxTheme);
      label = 'GPU';
      main  = info.pct + '%';
      const tempStr = info.temp != null ? info.temp + '\u00b0C' : '';
      const vramStr = (info.vramUsedGB != null && info.vramTotalGB != null)
        ? info.vramUsedGB + '/' + info.vramTotalGB + 'G'
        : '';
      sub = [tempStr, vramStr].filter(Boolean).join('  ');
      break;
    }
    default:
      return;
  }

  send({ event: 'setTitle', context, payload: { title: '', target: 0 } });

  const debugTag = debugLog
    ? `<text x="36" y="70" font-family="sans-serif" font-size="7" fill="#556677" text-anchor="middle">${escapeXml(statName)}</text>`
    : '';

  const displayLabel = showLabel ? (customLabel || label) : '';

  let svgBody;
  if (extraLines) {
    // Custom multi-line layout (used for net): override first line with custom label if set
    const lines = extraLines.map((l, i) => {
      const text = (i === 0 && showLabel && customLabel) ? customLabel : l.text;
      return { ...l, text };
    });
    // If label hidden, shift all lines up slightly
    const yOffset = showLabel ? 0 : -6;
    svgBody = lines.map(l =>
      `<text x="36" y="${l.y + yOffset}" font-family="sans-serif" font-size="${l.size}" font-weight="bold" fill="${color}" text-anchor="middle">${l.text}</text>`
    ).join('\n    ') + '\n    ' + debugTag;
  } else {
    if (displayLabel) {
      svgBody = `<text x="36" y="14" font-family="sans-serif" font-size="11" font-weight="bold" fill="${color}" text-anchor="middle">${escapeXml(displayLabel)}</text>
    <text x="36" y="38" font-family="sans-serif" font-size="18" font-weight="bold" fill="${color}" text-anchor="middle">${main}</text>
    <text x="36" y="57" font-family="sans-serif" font-size="10" fill="${color}" text-anchor="middle">${sub}</text>
    ${debugTag}`;
    } else {
      svgBody = `<text x="36" y="30" font-family="sans-serif" font-size="22" font-weight="bold" fill="${color}" text-anchor="middle">${main}</text>
    <text x="36" y="50" font-family="sans-serif" font-size="12" fill="${color}" text-anchor="middle">${sub}</text>
    ${debugTag}`;
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72">
    <rect width="72" height="72" fill="#0f0f19" rx="4"/>
    ${svgBody}
  </svg>`;
  const b64 = Buffer.from(svg).toString('base64');
  send({ event: 'setImage', context, payload: { image: 'data:image/svg+xml;base64,' + b64, target: 0 } });
}

function showCurrent(context) {
  const state = contexts[context];
  if (!state || !state.stats.length) return;
  renderStat(context, state.stats[state.statIndex]);
}

/* ------------------------------------------------------------------ */
/*  Monitor lifecycle                                                   */
/* ------------------------------------------------------------------ */

function parseStats(str, settings) {
  settings = settings || {};
  const drives = (settings.diskDrives || '').split(',').map(s => s.trim().replace(/[:\\/]/g, '')).filter(Boolean);
  const ifaces = (settings.netInterfaces || '').split(',').map(s => s.trim()).filter(Boolean);

  function expandStat(s) {
    if (s === 'disk') return drives.length ? drives.map(d => 'disk:' + d) : ['disk'];
    if (s === 'net')  return ifaces.length ? ifaces.map(i => 'net:'  + i) : ['net'];
    if (s === 'gpu' && !gpuBackend) return [];
    return [s];
  }

  const valid = new Set(ALL_STATS);
  const base  = (str && str.trim())
    ? str.split(',').map(s => s.trim().toLowerCase()).filter(s => valid.has(s))
    : ALL_STATS;
  const result = base.flatMap(expandStat);
  return result.length ? result : base.flatMap(expandStat);
}

function startMonitor(context, cycleInterval, refreshInterval, stats, showLabel, labelText, theme) {
  stopMonitor(context);
  contexts[context] = { statIndex: 0, cycleTimer: null, refreshTimer: null, cycleInterval, refreshInterval, stats, showLabel: !!showLabel, labelText: labelText || '', theme: theme || DEFAULT_THEME };
  showCurrent(context);
  scheduleCycle(context);
  scheduleRefresh(context);
}

function stopMonitor(context) {
  if (contexts[context]) {
    clearTimeout(contexts[context].cycleTimer);
    clearTimeout(contexts[context].refreshTimer);
    delete contexts[context];
  }
}

function stepStat(context, ticks) {
  const state = contexts[context];
  if (!state || !state.stats.length) return;
  const len       = state.stats.length;
  state.statIndex = ((state.statIndex + ticks) % len + len) % len;
  showCurrent(context);
  // Reset both timers so the new stat gets a full display + refresh cycle
  scheduleCycle(context);
  scheduleRefresh(context);
}

// Advances to the next stat automatically
function scheduleCycle(context) {
  if (!contexts[context]) return;
  clearTimeout(contexts[context].cycleTimer);
  const ms = (contexts[context].cycleInterval || DEFAULT_CYCLE_S) * 1000;
  contexts[context].cycleTimer = setTimeout(() => {
    const state = contexts[context];
    if (!state) return;
    const len = state.stats.length;
    state.statIndex = (state.statIndex + 1) % len;
    showCurrent(context);
    scheduleCycle(context);
    scheduleRefresh(context); // restart refresh timer for the new stat
  }, ms);
}

// Re-reads and redraws the current stat without advancing
function scheduleRefresh(context) {
  if (!contexts[context]) return;
  clearTimeout(contexts[context].refreshTimer);
  const ms = (contexts[context].refreshInterval || DEFAULT_REFRESH_S) * 1000;
  contexts[context].refreshTimer = setTimeout(() => {
    showCurrent(context);
    scheduleRefresh(context);
  }, ms);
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
/*  Message handler                                                     */
/* ------------------------------------------------------------------ */

function handleMessage(msg) {
  const { event, context } = msg;

  switch (event) {
    case 'willAppear': {
      const s = msg.payload.settings || {};
      if (s.debugLog != null) { debugLog = !!s.debugLog; log('[debug] logging ' + (debugLog ? 'enabled' : 'disabled')); }
      log(`[willAppear] ctx:${(context || '').slice(0, 8)}`);
      startMonitor(context, Math.max(1, s.cycleInterval || DEFAULT_CYCLE_S), Math.max(1, s.refreshInterval || DEFAULT_REFRESH_S), parseStats(s.stats, s), s.show_label, s.label_text, s.theme);
      break;
    }

    case 'encoderRotate':
    case 'dialRotate': {
      log(`[${event}] ctx:${(context || '').slice(0, 8)} ticks:${msg.payload.ticks || 1}`);
      if (contexts[context]) stepStat(context, msg.payload.ticks || 1);
      else log(`[${event}] no state for ctx:${(context || '').slice(0, 8)}`);
      break;
    }

    case 'encoderPress':
    case 'dialDown':
    case 'keyDown': {
      log(`[${event}] ctx:${(context || '').slice(0, 8)}`);
      if (contexts[context]) stepStat(context, 1);
      else log(`[${event}] no state for ctx:${(context || '').slice(0, 8)}`);
      break;
    }

    case 'willDisappear':
      log(`[willDisappear] ctx:${(context || '').slice(0, 8)}`);
      stopMonitor(context);
      break;

    case 'didReceiveSettings': {
      const s = msg.payload.settings || {};
      if (s.debugLog != null) { debugLog = !!s.debugLog; log('[debug] logging ' + (debugLog ? 'enabled' : 'disabled')); }
      stopMonitor(context);
      startMonitor(context, Math.max(1, s.cycleInterval || DEFAULT_CYCLE_S), Math.max(1, s.refreshInterval || DEFAULT_REFRESH_S), parseStats(s.stats, s), s.show_label, s.label_text, s.theme);
      break;
    }

    case 'sendToPlugin': {
      const pl = (msg.payload) || {};
      if (pl.action === 'getNetInterfaces') {
        const ifaces = os.networkInterfaces();
        const list = Object.entries(ifaces)
          .filter(([, addrs]) => addrs.some(a => !a.internal))
          .map(([name, addrs]) => {
            const v4 = addrs.find(a => a.family === 'IPv4' && !a.internal);
            return { name, ip: v4 ? v4.address : '' };
          });
        send({ event: 'sendToPropertyInspector', context, payload: { action: 'netInterfaces', list } });
      }
      if (pl.action === 'getDiskDrives') {
        const list = [];
        if (process.platform === 'win32') {
          for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
            try { fs.statfsSync(letter + ':/'); list.push(letter); } catch (_) {}
          }
        } else {
          // On Linux, list mount points from /proc/mounts
          try {
            const mounts = fs.readFileSync('/proc/mounts', 'utf8').split('\n')
              .map(l => l.split(' ')[1]).filter(m => m && m.startsWith('/') && !m.startsWith('/proc') && !m.startsWith('/sys') && !m.startsWith('/dev'));
            list.push(...[...new Set(mounts)]);
          } catch (_) {}
        }
        send({ event: 'sendToPropertyInspector', context, payload: { action: 'diskDrives', list } });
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
