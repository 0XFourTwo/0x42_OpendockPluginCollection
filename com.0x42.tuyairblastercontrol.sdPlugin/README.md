# IR Control — OpenDeck Plugin

Send IR commands from an OpenDeck dial via a Tuya IR blaster.
Supports standard database remotes and custom learned/DIY remotes.

---

## Requirements

| Requirement | Notes |
|---|---|
| Python 3.8+ | Must be on PATH (`python3` / `py` on Windows) |
| tinytuya | Installed by `setup.js` |
| Node.js 16+ | Comes with OpenDeck |
| Tuya IoT account | Free at https://iot.tuya.com |
| Tuya IR blaster | Any Tuya/Smart Life IR blaster device |

---

## Initial Setup

Run once after installing the plugin:

```bash
node setup.js
```

This installs Python (`tinytuya`) and Node (`ws`) dependencies and generates the plugin icon. Works on Windows, macOS, and Linux.

---

## Tuya API Setup

### 1 — Create a cloud project

1. Go to [https://iot.tuya.com](https://iot.tuya.com) and sign in (create a free account if needed).
2. Navigate to **Cloud → Development → Create Cloud Project**.
3. Give it a name, choose your **Data Centre** (the region closest to you):
   - `eu` — Europe
   - `us` — Americas
   - `cn` — China
   - `in` — India
   - `sg` — Singapore / Asia-Pacific
4. Under **Development Method** select **Smart Home**.

### 2 — Subscribe to API products

Inside your project, go to **API Products** and subscribe to:

- **IoT Core** — device listing and control
- **IR Control Hub** — IR blaster commands

### 3 — Copy credentials

From the project **Overview** tab, copy:

- **Access ID** (Client ID)
- **Access Secret** (Client Secret)

### 4 — Link your Smart Life account

1. In the Tuya console: **Cloud → Devices → Link Tuya App Account**.
2. Scan the QR code with the Smart Life or Tuya app.

### 5 — Find your IR blaster's Device ID

In the Smart Life app:
Tap your IR blaster → **···** (top right) → **Device Info** → copy **Virtual ID**.

---

## Plugin Configuration

Open the property inspector for an IR Control button by long-pressing the dial or clicking the action in the OpenDeck software.

| Field | Description |
|---|---|
| **Region** | Your Tuya data-centre region (`eu`, `us`, `cn`, `in`, `sg`) |
| **Access ID** | Client ID from the Tuya console |
| **Access Secret** | Client Secret from the Tuya console |
| **IR Blaster Device ID** | Virtual ID of your IR blaster |
| **Remote** | Remote ID or name (e.g. `My TV`). Use **Discover Remotes** to find it. |
| **Button Sequence** | Comma-separated key names or IDs. Rotating the dial cycles through them. |
| **API Version** | See table below |
| **Show "IR CONTROL" label** | Toggle the label text on the button |
| **Enable debug logging** | Writes verbose logs to `log/debug.log` |

### API Version

| Setting | Endpoint used | Best for |
|---|---|---|
| `auto` (recommended) | v1.0 for standard keys, v2.0 for learned keys | Most setups |
| `v1.0` | `/v1.0/infrareds/.../command` | Standard database remotes (TVs, fans, etc.) |
| `v2.0` | `/v2.0/infrareds/.../raw/command` | Learned / DIY / custom remotes |

If you are unsure, leave it on **auto**.

---

## Discovering Remotes and Keys

Use the **Discover Remotes** and **Discover Keys** buttons in the property inspector.
Alternatively, run `discover.py` directly from the terminal:

```bash
# List all remotes and their keys for a device
python3 discover.py eu MY_ID MY_SECRET MY_DEVICE_ID

# Find a specific remote by name
python3 discover.py eu MY_ID MY_SECRET MY_DEVICE_ID --remote "My TV"

# Find a specific key by name across all remotes
python3 discover.py eu MY_ID MY_SECRET MY_DEVICE_ID --key "Power"

# Enable verbose API logging
python3 discover.py eu MY_ID MY_SECRET MY_DEVICE_ID --debug
```

---

## Sending Commands (ir.py)

```bash
python3 ir.py send <region> <access_id> <access_secret> \
                   <device_id> <remote_id_or_name> <key_id_or_name> \
                   [api_version] [--debug]
```

Examples:

```bash
# Send "Power" to "Living Room TV" using auto mode (recommended)
python3 ir.py send eu MY_ID MY_SECRET DEV_ID "Living Room TV" "Power" auto --debug

# Force v1.0 endpoint
python3 ir.py send eu MY_ID MY_SECRET DEV_ID "Living Room TV" "Power" v1.0

# Force v2.0 endpoint (learned/DIY remote)
python3 ir.py send eu MY_ID MY_SECRET DEV_ID "DIY Remote" "Button1" v2.0
```

Output is a single JSON line:

```json
{"ok": true}
{"ok": false, "error": "command or value not support"}
```

---

## Dial Behaviour

| Action | Result |
|---|---|
| Rotate right | Advance to next key in the sequence |
| Rotate left | Go back to previous key in the sequence |
| Press dial | Send the currently selected key |
| Long-press dial | Show remote info overlay (auto-dismisses after 5 s) |

---

## Debugging

1. Enable **debug logging** in the property inspector.
2. Reproduce the issue.
3. Check `log/debug.log` inside the plugin directory.

To debug `ir.py` or `discover.py` directly, append `--debug` to the command:

```bash
python3 ir.py send eu MY_ID MY_SECRET DEV_ID "My TV" "Power" auto --debug
```

This prints all API requests and responses to stderr so you can see exactly what is being sent and what the Tuya API replies with.

---

## File Overview

| File | Purpose |
|---|---|
| `plugin.js` | Main plugin process — handles dial events and spawns Python |
| `ir.py` | Sends a single IR command via the Tuya Cloud API |
| `discover.py` | Lists devices, remotes, and keys from the Tuya Cloud API |
| `propertyinspector.html` | Configuration UI shown in the OpenDeck software |
| `setup.js` | One-time setup: installs dependencies, generates icon |
| `manifest.json` | OpenDeck plugin manifest |
