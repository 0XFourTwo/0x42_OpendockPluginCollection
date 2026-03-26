# CatDog Button — OpenDeck Plugin

An OpenDeck / Mirabox Stream Dock plugin that shows a **cat** on a key when idle and switches to a **dog** when pressed, while opening a **Hello World** popup window.

## Requirements

- [OpenDeck](https://github.com/nicktindall/cyclon.js) (or any Stream Deck SDK-compatible host)
- Node.js ≥ 14 (only needed if OpenDeck does not bundle its own Node.js runtime)

## First-time setup

```bash
npm install        # installs the 'ws' WebSocket package
npm run setup      # generates images/cat.png, images/dog.png, images/icon.png
```

`setup.js` uses only built-in Node.js modules — no extra dependencies are needed to run it.

## Installation

Copy (or symlink) this entire folder into your OpenDeck plugins directory:

| Platform | Plugins directory |
|----------|-------------------|
| Windows  | `%APPDATA%\OpenDeck\plugins\` |
| macOS    | `~/Library/Application Support/OpenDeck/plugins/` |
| Linux    | `~/.config/OpenDeck/plugins/` |

The folder name **must** match the plugin UUID: `com.0x42.tickerdmm`.

Restart OpenDeck. The **CatDog Button** action should appear in the actions list.

## Usage

1. Drag **CatDog Button** onto a key on your stream dock.
2. The key shows a **cat** when idle.
3. **Press** the key → the image changes to a **dog** and a Hello World window opens.
4. **Release** → the image returns to the cat.

## Replacing the images

Replace `images/cat.png` and `images/dog.png` with any 72×72 PNG images you prefer. The plugin loads them at startup, so restart OpenDeck after replacing them.

## Cross-platform notes

| Platform | How "Hello World" opens |
|----------|-------------------------|
| Windows  | `start ""` (default browser / file handler) |
| macOS    | `open` command |
| Linux    | `xdg-open` |

When running as a browser-based plugin (inside OpenDeck's Electron renderer), the plugin uses `window.open()` with a fallback to the `openUrl` SDK event.

## File overview

| File | Purpose |
|------|---------|
| `manifest.json` | Plugin metadata & action definitions |
| `plugin.js` | Plugin logic (Node.js + browser compatible) |
| `hello.html` | Hello World popup window |
| `setup.js` | Generates placeholder PNG images (no dependencies) |
| `package.json` | Node.js package descriptor |
| `images/` | Generated icon and button images |
