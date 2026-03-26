# 0xFourTwo's OpenDeck Plugins

I have a Mirabox N4 ([mirabox.net](https://mirabox.net/)) — cheap Stream Deck alternatives sold under a bunch of different names, but they're all essentially the same OEM device you'll find all over the usual online shopping sites.

I dual boot Linux and Windows and wanted to use mine on both, but the plugins I came across either didn't work reliably across operating systems, had inconsistent theming, or just didn't do what I actually needed. So I built my own.

On Windows I'm using the native StreamDock app, and on Linux I'm using [OpenDeck](https://github.com/nekename/OpenDeck). I'm running Linux Mint, but it should work fine on other distros and with other compatible devices too.

There's also a Tuya IR blaster plugin for controlling things like KVMs and air cons — tested with at least four different Tuya IR blaster models and works pretty well.

I also have a Mac but haven't gotten around to testing any of this on it yet — I'll update things once I do.

To get started, run the `check_dependencies` script to see if you need to install anything, then copy the `com.*` folders into your plugin directory. On my system those were `C:\Users\dotne\AppData\Roaming\HotSpot\StreamDock\plugins` on Windows and `~/.config/opendeck/plugins/` on Linux.

Some plugins require free API accounts — you'll find setup instructions under each plugin's settings. For Tuya specifically, you'll need to provide the device ID you want to connect to upfront; the free API tier doesn't allow enumerating device IDs, but once you've got that, everything else is auto-discovered.

The whole thing was vibe coded with Claude Code over a weekend, partly as an excuse to learn how that workflow actually feels in practice.

If you spot any bugs or have suggestions, feel free to let me know — no guarantees, but if I have time, why not. I'd also love to know if anyone else ends up using these, and if you find them useful, a star is always appreciated. :)

All plugins appear under the **"0xFourTwo's collection"** category in OpenDeck, unfortunately in StreamDock each plugin has its own category, I haven't managed to make the categories work across both tools and life's too short.


---

## Table of Contents

- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Plugins](#plugins)
  - [App Launcher](#app-launcher)
  - [Clock](#clock)
  - [Dial Actions](#dial-actions)
  - [IR Control (Tuya)](#ir-control-tuya)
  - [Macro Sender](#macro-sender)
  - [Profile Switcher (button)](#profile-switcher-button)
  - [Profile Switcher (rotary)](#profile-switcher-rotary)
  - [Slideshow](#slideshow)
  - [Stock Ticker (keypad)](#stock-ticker-keypad)
  - [Stock Ticker Rotary (dial)](#stock-ticker-rotary-dial)
  - [Stopwatch](#stopwatch)
  - [System Monitor](#system-monitor)
  - [Volume Control](#volume-control)
  - [Wake on LAN](#wake-on-lan)
  - [Weather](#weather)
- [Platform Compatibility](#platform-compatibility)
- [Deploying Changes](#deploying-changes)

---

## Prerequisites

### All platforms

**Node.js 14+** and **npm** — required by every plugin.

| Platform | Install |
|----------|---------|
| macOS | `brew install node` or download from nodejs.org |
| Windows | Download installer from nodejs.org |
| Linux | `sudo apt install nodejs npm` (or your distro's package manager) |

Verify: `node --version` and `npm --version`

---

## Installation

### 1. Clone / download the repository

```sh
git clone <your-repo-url> ~/dev/mira
cd ~/dev/mira
```

### 2. Install Node.js dependencies for each plugin

Each plugin folder contains a `package.json` with a single dependency on the `ws` WebSocket library. Run `npm install` in each one:

```sh
# Run from the root mira/ directory:
for d in com.0x42.*.sdPlugin; do
  (cd "$d" && npm install)
done
```

Or individually:

```sh
cd com.0x42.slideshow.sdPlugin       && npm install && cd ..
cd com.0x42.stockticker.sdPlugin     && npm install && cd ..
cd com.0x42.stocktickerrotary.sdPlugin && npm install && cd ..
cd com.0x42.profileswitcher.sdPlugin && npm install && cd ..
cd com.0x42.sysmon.sdPlugin          && npm install && cd ..
cd com.0x42.dialactions.sdPlugin     && npm install && cd ..
cd com.0x42.volumecontrol.sdPlugin   && npm install && cd ..
cd com.0x42.ircontrol.sdPlugin       && npm install && cd ..
```

### 3. Install Python dependencies (some plugins only)

**IR Control**, **Dial Actions**, and **Volume Control** require Python 3.

**Python 3 itself:**

| Platform | Install |
|----------|---------|
| macOS | `brew install python3` or download from python.org |
| Windows | Download from python.org (add to PATH during install) |
| Linux | `sudo apt install python3 python3-pip` |

**Plugin-specific Python packages:**

| Plugin | Package | Install command |
|--------|---------|-----------------|
| IR Control | `tinytuya` | `pip3 install tinytuya` |
| Dial Actions | `pynput` | `pip3 install pynput` |
| Volume Control | `pynput` | `pip3 install pynput` |

On Windows, `pip3` may just be `pip`. On some Linux systems you may need `pip3 install --user <package>` or `pip install --break-system-packages <package>`.

**Linux — Volume Control additional requirement:**

Volume Control uses `pactl` (PulseAudio / PipeWire) on Linux. This is installed by default on most desktop distros. If missing:

```sh
sudo apt install pulseaudio-utils   # Debian/Ubuntu
sudo pacman -S libpulse              # Arch
```

**Linux — Dial Actions additional requirement:**

`pynput` on Linux requires X11 or a compatible display server. It may need additional packages:

```sh
sudo apt install python3-xlib   # if pynput fails to import on X11
```

On Wayland, mouse injection via `pynput` may not work without `xdotool` or running under XWayland.

### 4. Deploy plugins to OpenDeck

Copy all plugin folders to the OpenDeck plugins directory using the provided script:

**Linux / macOS:**

```sh
cd ~/dev/mira
bash prop.sh
```

This runs:
```sh
cp -rf /home/myuser/dev/mira/* /home/myuser/.config/opendeck/plugins/
```

**Windows:**

Manually copy each `com.0x42.*.sdPlugin` folder to your OpenDeck plugins directory (typically `%APPDATA%\OpenDeck\plugins\`). You can also create a `prop.bat`:

```bat
xcopy /E /I /Y "%USERPROFILE%\dev\mira\com.0x42.*" "%APPDATA%\OpenDeck\plugins\"
```

### 5. Restart OpenDeck

After deploying, restart the OpenDeck application so it picks up the new plugins.

---

## Plugins

---

### Slideshow

**Type:** Keypad button
**File:** `com.0x42.slideshow.sdPlugin/plugin.js`

Cycles through images from the plugin's `images/` folder automatically, displaying each one on the button. Pressing the button immediately advances to the next image and resets the auto-advance timer.

**How it works:**
- On startup, all image files in `images/` are loaded into memory as base64-encoded SVG/PNG data (files matching `icon.*` are excluded so the plugin's own icon isn't in the rotation)
- Images cycle on a configurable interval (default 5 seconds)
- Button press skips to the next image and resets the timer

**Settings (Property Inspector):**

| Field | Description | Default |
|-------|-------------|---------|
| Delay (seconds) | How long each image is displayed | 5 |

**Adding images:**
Drop any image files (PNG, JPG, SVG, GIF) into `com.0x42.slideshow.sdPlugin/images/`. Re-deploy and restart OpenDeck.

**Platform support:** Linux, macOS, Windows

---

### Stock Ticker (keypad)

**Type:** Keypad button
**File:** `com.0x42.stockticker.sdPlugin/plugin.js`

Displays rotating stock prices on a keypad button. Fetches live prices from the [iTick API](https://itick.org) and cycles through a configurable list of tickers.

**How it works:**
- Prices refresh on a configurable interval (default 8 seconds)
- The displayed ticker cycles on its own interval (default 8 seconds)
- Pressing the button advances to the next ticker immediately, or opens an "emergency URL" if one is configured
- Price and percentage change are displayed on an SVG-rendered button face

**Ticker format:**

| Format | Example | Meaning |
|--------|---------|---------|
| `CODE.REGION` | `AAPL.US` | US stock |
| `CODE.REGION` | `0700.HK` | HK stock (leading zeros stripped automatically) |
| `CODE.REGION` | `7203.T` | Tokyo stock |
| `BTC` | `BTC` | Shorthand — resolves to `BTCUSDT.BA` (Binance) |
| `ETH` | `ETH` | Shorthand — resolves to `ETHUSDT.BA` (Binance) |
| Crypto explicit | `BTCUSDT.BA` | Full crypto format |

Multiple tickers: comma-separated, e.g. `AAPL.US, MSFT.US, BTC`

**Settings (Property Inspector):**

| Field | Description |
|-------|-------------|
| iTick API Token | Your API key from itick.org |
| Tickers | Comma-separated list of ticker symbols |
| Cycle Interval (s) | How often to advance to the next ticker |
| Refresh Interval (s) | How often to fetch new price data |
| Emergency URL | URL opened when the button is pressed |

**iTick API:**
Register at [itick.org](https://itick.org) for a free API token. The plugin uses:
- `GET /stock/quote?region=XX&code=SYM` for equities
- `GET /crypto/quote?region=BA&code=BTCUSDT` for crypto
- `GET /stock/info?region=XX&code=SYM&type=stock` for company names

**Platform support:** Linux, macOS, Windows

---

### Stock Ticker Rotary (dial)

**Type:** Dial / encoder
**File:** `com.0x42.stocktickerrotary.sdPlugin/plugin.js`

Identical to Stock Ticker (keypad) but designed for the rotary dial. Rotating the dial steps through the ticker list instead of waiting for the auto-cycle timer.

**Behaviour differences from the keypad version:**

- Rotating clockwise advances one ticker; counter-clockwise goes back
- Pressing the dial opens the emergency URL (if configured), same as the keypad button press

All settings are identical to the keypad version.

**Platform support:** Linux, macOS, Windows

---

### Profile Switcher (button)

**Type:** Keypad button
**File:** `com.0x42.profileswitcherbutton.sdPlugin/plugin.js`

Switches between profiles on a keypad button. The button displays the current profile name; pressing it cycles to the next profile.

**Platform support:** Linux (OpenDeck), Windows (StreamDock)

**How it works:**
- On Linux, profiles are read from `~/.config/opendeck/profiles/<deviceId>/`
- On Windows, profiles are read from `%APPDATA%\HotSpot\StreamDock\profiles\` using the active device model from `StreamDockConfig.ini`
- The device ID / model is auto-detected

**Dual WebSocket connection (important implementation detail):**

OpenDeck restricts the `switchProfile` event to a whitelist of specific plugin UUIDs. This plugin works around that by maintaining two simultaneous WebSocket connections:

1. **Primary socket** — registers as the real plugin UUID to receive user events (`willAppear`, `keyDown`, etc.)
2. **Secondary socket** — registers as `opendeck_alternative_elgato_implementation` (a whitelisted UUID) to send the `switchProfile` event

**Settings:** None — profiles are discovered automatically.

---

### Profile Switcher (rotary)

**Type:** Dial / encoder
**File:** `com.0x42.profileswitcherrotary.sdPlugin/plugin.js`

Same as the button version but for the rotary dial. Rotating clockwise advances to the next profile; counter-clockwise goes back. The dial face shows the current profile name and optionally the previous/next profile names.

**Platform support:** Linux (OpenDeck), Windows (StreamDock)

**Settings (Property Inspector):**

| Field | Description |
|-------|-------------|
| Label | Custom label shown on the dial face |
| Show label | Toggle label display |
| Show prev/next profile names | Show adjacent profile names in smaller text |

---

### System Monitor

**Type:** Keypad button or dial
**File:** `com.0x42.sysmon.sdPlugin/plugin.js`

Cycles through system statistics on the button/dial display: CPU usage, RAM usage, disk usage, network throughput, and GPU usage.

**Statistics displayed:**

| Stat | Data source | Platform |
|------|------------|---------|
| CPU | `os.cpus()` (Node.js built-in) | All platforms |
| RAM | `os.freemem()` / `os.totalmem()` | All platforms |
| Disk | `df -k /` command | Linux, macOS |
| Network | `/proc/net/dev` | **Linux only** |
| GPU (AMD/Intel) | `/sys/class/drm/.../gpu_busy_percent` | **Linux only** |
| GPU (NVIDIA) | `nvidia-smi` | Linux, Windows |

**GPU detection (Linux):**
1. Scans `/sys/class/drm/card*/device/gpu_busy_percent` for AMD and Intel Arc/integrated GPUs
2. Falls back to `nvidia-smi` if no DRM sysfs GPU is found
3. Reports "no GPU detected" if neither is available

**Settings (Property Inspector):**

| Field | Description | Default |
|-------|-------------|---------|
| Cycle interval (s) | How long each stat is shown | 5 |
| Refresh interval (s) | How often data is re-read | 2 |

**Platform support:** CPU and RAM work everywhere. Disk, network, and GPU stats are Linux-only (or Linux/Windows for NVIDIA). On macOS/Windows, those stats will show as unavailable.

**Optional: NVIDIA drivers**
If you have an NVIDIA GPU on Linux or Windows, install the NVIDIA drivers which include `nvidia-smi`. On Linux this is typically included with the proprietary NVIDIA driver package.

---

### Dial Actions

**Type:** Dial / encoder
**Files:** `com.0x42.dialactions.sdPlugin/plugin.js`, `action.py`

Turns the rotary dial into a scroll wheel or zoom control for the active window. Pressing the dial cycles between modes.

**Modes:**

| Mode | Dial rotation | Display |
|------|--------------|---------|
| Scroll | Scrolls vertically | "SCROLL" |
| Horizontal scroll | Scrolls horizontally | "HSCROLL" |
| Zoom | Ctrl+/Ctrl- (Cmd+/Cmd- on macOS) | "ZOOM" |

**How it works:**
- Each dial tick spawns `action.py` with the current mode and direction
- `action.py` uses `pynput` to inject mouse scroll events or keyboard shortcuts
- On macOS, zoom uses `Cmd +`/`Cmd -`; on all other platforms it uses `Ctrl +`/`Ctrl -`

**Dependency: pynput**

```sh
pip3 install pynput
```

**Linux notes:**
On X11, `pynput` works out of the box. On Wayland, mouse injection requires XWayland. If you see errors about display access, try running OpenDeck under XWayland or using `xdotool` as an alternative.

**Windows notes:**
`pynput` on Windows does not require any extra setup. It uses the Win32 `SendInput` API.

**macOS notes:**
You may need to grant OpenDeck (or the terminal running it) **Accessibility** permissions in System Settings → Privacy & Security → Accessibility for `pynput` to inject input events.

**Platform support:** Linux, macOS, Windows

---

### Volume Control

**Type:** Dial / encoder
**Files:** `com.0x42.volumecontrol.sdPlugin/plugin.js`, `volume.py`

Controls system audio volume with the rotary dial and toggles mute on press.

**Behaviour:**
- Rotating adjusts volume by 3% per tick (on platforms with direct control)
- Pressing the dial toggles mute
- The display updates every 2 seconds to stay in sync with external volume changes (e.g. from the OS mixer)
- A speaker icon changes appearance when muted

**Platform backends:**

| Platform | Backend | Notes |
|----------|---------|-------|
| Linux | `pactl` (PulseAudio / PipeWire) | Supports both output and input |
| macOS | `osascript` | Supports both output and input |
| Windows | `pynput` media keys | Output only; uses `Key.media_volume_up/down/mute` |

**Settings (Property Inspector):**

| Field | Description | Options |
|-------|-------------|---------|
| Target | Which audio device to control | `output` (default), `input` |

**Dependencies:**

- All platforms: `pip3 install pynput`
- Linux: `pactl` — install via `sudo apt install pulseaudio-utils`
- macOS: `osascript` is built into macOS, no install needed
- Windows: `pynput` media keys are used as fallback (no `pactl` or `osascript`)

**Platform support:** Linux, macOS, Windows
> Input (microphone) volume control is not supported on Windows.

---

### IR Control (Tuya)

**Type:** Keypad button
**Files:** `com.0x42.tuyairblastercontrol.sdPlugin/plugin.js`, `ir.py`, `discover.py`

Sends IR commands via a Tuya-compatible IR blaster using the Tuya Cloud API. The dial rotates through a list of configured IR keys; pressing the dial shows an info popup of configured keys.

**Behaviour:**
- **Rotating** cycles through the configured key sequence and sends the selected key 250 ms after you stop rotating
- **Pressing** the dial shows a 5-second popup listing all configured keys with the current one highlighted
- **Sending:** A yellow glow flash appears on the button for 500 ms while the command is being sent
- If you rotate while a flash is in progress, the flash is cancelled immediately
- If an API call is already in flight, dial input is ignored until it completes

**Setup steps:**

1. **Get a Tuya developer account:**
   Sign up at [iot.tuya.com](https://iot.tuya.com), create a Cloud Project, and subscribe to the **Smart Home** and **IR Control Hub** API products.

2. **Link your IR blaster:**
   Pair your IR blaster in the Smart Life app, then link the app account to your Tuya Cloud project.

3. **Find your Device ID:**
   In the Smart Life app: tap your IR blaster → `···` → Device Info → copy the **Virtual ID**.

4. **Configure the plugin:**
   In the OpenDeck Property Inspector for the IR Control button, enter:
   - Region (`eu`, `us`, `cn`, `in`, `sg`, etc.)
   - Access ID (Client ID from Tuya console)
   - Access Secret (Client Secret)
   - Device ID (from step 3)
   - Remote ID or name (use "Discover Remotes" button)
   - Key sequence (use "Discover Keys" button)

**Property Inspector discovery tools:**
- **Discover Remotes** — queries your IR blaster for all paired remotes; click one to fill the Remote field
- **Discover Keys** — lists all keys for the selected remote; select multiple and click "Add Selected to Sequence"

**Tuya API details:**
The plugin uses the v2.0 endpoint, which is required for `infrared_diy` type remotes:

```
POST /v2.0/infrareds/{device_id}/remotes/{remote_id}/raw/command
Body: { "category_id": <int>, "key_id": <int>, "key": "<key_name>" }
```

> The v1.0 `/command` endpoint returns error 1110 "illegal param" for DIY remotes — do not use it.

**Settings fields:**

| Field | Description |
|-------|-------------|
| Region | Tuya API region code |
| Access ID | Tuya Cloud project Client ID |
| Access Secret | Tuya Cloud project Client Secret |
| IR Blaster Device ID | Virtual ID of your IR blaster |
| Remote | Remote ID or name (e.g. "My TV") |
| Button Sequence | Comma-separated key names or IDs |

**Dependencies:**

```sh
pip3 install tinytuya
```

**Platform support:** Linux, macOS, Windows

---

### App Launcher

**Type:** Keypad button
**File:** `com.0x42.applauncher.sdPlugin/plugin.js`

Launches applications or runs commands from a configurable list. Each button press fires the assigned command for the active slot.

**How it works:**
- Quick picks are loaded from `quickpicks.conf` in the plugin folder at startup
- The picker also auto-discovers installed applications (Linux: `.desktop` files; Windows: Start Menu `.lnk` shortcuts)
- Each entry can be filtered to specific platforms (`W`=Windows, `L`=Linux, `M`=macOS) so the same config file works across dual-boot setups

**`quickpicks.conf` format:**

```
# label | command | icon (optional) | platform filter (optional: W/L/M)
Terminal | xterm | terminal | L
Notepad  | notepad.exe | | W
Browser  | firefox | firefox |
```

Lines starting with `#` or `//` are ignored. Platform filter is optional — omit to show on all platforms.

**Platform support:** Linux, macOS, Windows

---

### Clock

**Type:** Keypad button
**File:** `com.0x42.clock.sdPlugin/plugin.js`

Displays the current time and date on a button. Supports a single-timezone full display or a compact multi-timezone view showing up to 5 cities simultaneously.

**Settings (Property Inspector):**

| Field | Description | Default |
|-------|-------------|---------|
| Timezone | IANA timezone string (e.g. `America/New_York`) | System local |
| Number of timezones | 1–5; >1 switches to compact multi-city view | 1 |
| 24h format | Toggle 12h/24h | On |
| Show seconds | Include seconds in time display | Off |
| Date format | `DMY`, `MDY`, or `YMD` | DMY |
| Month format | `short` (Jan), `long` (January), `number` (01) | short |
| Show day of week | Show Sun/Mon/etc | Off |
| Show label | Show a custom label below the time | Off |
| Label text | Custom label string | — |

In multi-timezone mode each slot has its own timezone and optional city label.

**Platform support:** Linux, macOS, Windows

---

### Macro Sender

**Type:** Keypad button
**File:** `com.0x42.macrosender.sdPlugin/plugin.js`

Sends keyboard macros — sequences of key combos, typed text, and delays — on button press. Also ships with a library of built-in SVG icons (and coloured variants in all 9 themes) that you can assign to each button.

**Macro syntax** (one instruction per line):

| Line | Effect |
|------|--------|
| `CTRL+C` | Send a key combo (modifiers joined with `+`) |
| `type:hello world` | Type literal text |
| `delay:500` | Wait 500 ms |
| `# comment` | Ignored |

**Key names:** Standard names like `ENTER`, `ESC`, `TAB`, `F1`–`F24`, `CTRL`, `ALT`, `SHIFT`, `WIN`/`CMD`, arrow keys, `PAGEUP`, `HOME`, `END`, media keys (`MUTE`, `VOLUMEUP`, `PLAYPAUSE`, `NEXTTRACK`, etc.).

**Settings (Property Inspector):**

| Field | Description |
|-------|-------------|
| Macro | Multi-line macro script |
| Icon | Built-in icon picker (includes coloured variants) |
| Label | Text shown on the button |

**Platform support:** Linux, macOS, Windows

---

### Stopwatch

**Type:** Keypad button
**File:** `com.0x42.stopwatch.sdPlugin/plugin.js`

A simple stopwatch on a button. The display changes colour to reflect state: bright when running, dimmed when paused, dark when at zero.

**Controls:**
- **Short press** — toggle start / pause
- **Long press (≥700 ms)** — reset to zero

**Settings (Property Inspector):**

| Field | Description | Default |
|-------|-------------|---------|
| Show tenths | Display tenths of a second | Off |
| Show label | Show a label above the timer | On |
| Label text | Custom label | STOPWATCH |

**Platform support:** Linux, macOS, Windows

---

### Wake on LAN

**Type:** Keypad button
**File:** `com.0x42.wakeonlan.sdPlugin/plugin.js`

Sends Wake-on-LAN magic packets to one or more hosts on button press. The button shows how many hosts are configured; after pressing it briefly flashes green (sent) or red (error).

**Settings (Property Inspector):**

Up to 10 hosts, each with:

| Field | Description | Default |
|-------|-------------|---------|
| Enabled | Toggle this host on/off | — |
| Name | Display name | Host N |
| MAC address | Target MAC (`AA:BB:CC:DD:EE:FF` or `-`/`.` separated) | — |
| Broadcast address | Network broadcast (e.g. `192.168.1.255`) | `255.255.255.255` |
| Port | WoL UDP port | 9 |

**Platform support:** Linux, macOS, Windows (pure Node.js UDP)

---

### Weather

**Type:** Keypad button
**File:** `com.0x42.weather.sdPlugin/plugin.js`

Displays live weather from the OpenWeatherMap free API. Supports a single-city full display (temperature + condition) or a compact multi-city view showing up to 5 cities at once.

**Settings (Property Inspector):**

| Field | Description |
|-------|-------------|
| API Key | Free key from [openweathermap.org](https://openweathermap.org) |
| Number of cities | 1–5 |
| City N | City name (e.g. `London` or `London,GB`) |
| Label N | Optional display label (e.g. `Home`) |
| Units | `metric` (°C), `imperial` (°F), `standard` (K) |
| Refresh interval | How often to fetch new data (seconds) |

The "Check" button in the PI validates each city against the API before you save.

**API:** OpenWeatherMap free tier — sign up at [openweathermap.org](https://openweathermap.org), then copy your key from "My API keys". New keys can take ~2 hours to activate.

**Platform support:** Linux, macOS, Windows

---

## Platform Compatibility

| Plugin | Linux | macOS | Windows | Notes |
|--------|-------|-------|---------|-------|
| App Launcher | Yes | Yes | Yes | Pure Node.js |
| Clock | Yes | Yes | Yes | Pure Node.js |
| Dial Actions | Yes | Yes | Yes | Wayland needs XWayland; macOS needs Accessibility permission |
| IR Control (Tuya) | Yes | Yes | Yes | Requires Tuya Cloud account |
| Macro Sender | Yes | Yes | Yes | Pure Node.js |
| Profile Switcher (button) | Yes | — | Yes | Linux: OpenDeck; Windows: StreamDock |
| Profile Switcher (rotary) | Yes | — | Yes | Linux: OpenDeck; Windows: StreamDock |
| Slideshow | Yes | Yes | Yes | Pure Node.js |
| Stock Ticker | Yes | Yes | Yes | Pure Node.js |
| Stock Ticker Rotary | Yes | Yes | Yes | Pure Node.js |
| Stopwatch | Yes | Yes | Yes | Pure Node.js |
| System Monitor | Full | CPU/RAM only | CPU/RAM + NVIDIA | Disk/Net/AMD GPU are Linux-only |
| Volume Control | Yes (in+out) | Yes (in+out) | Yes (out only) | Input unsupported on Windows |
| Wake on LAN | Yes | Yes | Yes | Pure Node.js UDP |
| Weather | Yes | Yes | Yes | Requires free OpenWeatherMap API key |

---

## Deploying Changes

After editing any plugin file, re-deploy with:

```sh
cd ~/dev/mira
bash prop.sh
```

Then restart OpenDeck. The deploy script does a simple recursive copy of all plugin folders into the OpenDeck plugins directory.

**Windows equivalent:**

```bat
xcopy /E /I /Y "%USERPROFILE%\dev\mira\com.0x42.*" "%APPDATA%\OpenDeck\plugins\"
```

---

## Code Structure

Each plugin follows the same pattern:

```
com.0x42.<name>.sdPlugin/
  manifest.json        # Plugin metadata, action UUIDs, OS support
  plugin.js            # Main plugin process (Node.js, WebSocket client)
  propertyinspector.html  # Settings UI shown in OpenDeck sidebar
  package.json         # npm metadata; dependency: ws
  images/              # Button icon images
  *.py                 # Python helpers (dialactions, volumecontrol, ircontrol only)
  log/                 # Log files written at runtime (ircontrol)
```

**plugin.js structure (common across all plugins):**

1. WebSocket connection to OpenDeck host on the port passed via `--port`
2. Registers with `{ event: registerEvent, uuid: pluginUUID }`
3. Handles events: `willAppear`, `willDisappear`, `didReceiveSettings`, `keyDown`/`dialDown`/`dialRotate`
4. Renders button faces as inline SVG encoded as base64 data URIs via `setImage`
5. Uses `setTitle` to clear any default title text

**Log files:**
IR Control writes a rolling log to `com.0x42.ircontrol.sdPlugin/log/ircontrol.log`.
