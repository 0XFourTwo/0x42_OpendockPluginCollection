#!/usr/bin/env python3
"""
Cross-platform volume control helper.

Usage:
  python3 volume.py up   [count] [target]   -- raise volume
  python3 volume.py down [count] [target]   -- lower volume
  python3 volume.py mute [target]           -- toggle mute
  python3 volume.py get  [target]           -- print JSON: {"volume": int|null, "muted": bool|null}

target : "output" (default) or "input"

Linux  : uses pactl (PulseAudio / PipeWire)
macOS  : uses osascript
Windows: uses pynput media keys for output; input not supported
"""

import sys
import re
import json
import platform
import subprocess
from pynput.keyboard import Controller as KeyboardController, Key

def _get_pycaw_endpoint(target='output'):
    from pycaw.pycaw import AudioUtilities
    if target == 'input':
        device = AudioUtilities.GetMicrophone()
    else:
        device = AudioUtilities.GetSpeakers()
    return device.EndpointVolume

PLATFORM   = platform.system()
STEP       = 3   # percent per dial tick for direct-control platforms
MEDIA_REPS = 2   # key-press repetitions per tick on Windows


# ── helpers ───────────────────────────────────────────────────────────────────

def _run(*cmd):
    return subprocess.check_output(list(cmd), text=True, stderr=subprocess.DEVNULL)


def _media(key, count=1):
    kb = KeyboardController()
    for _ in range(count):
        kb.press(key)
        kb.release(key)


def _linux_device(target):
    return '@DEFAULT_SOURCE@' if target == 'input' else '@DEFAULT_SINK@'


def _linux_noun(target):
    return 'source' if target == 'input' else 'sink'


# ── get ───────────────────────────────────────────────────────────────────────

def get_volume(target='output'):
    """Return {volume: int|null, muted: bool|null}."""
    try:
        if PLATFORM == 'Linux':
            noun   = _linux_noun(target)
            device = _linux_device(target)
            vol_out  = _run('pactl', f'get-{noun}-volume', device)
            m        = re.search(r'(\d+)%', vol_out)
            volume   = int(m.group(1)) if m else None
            mute_out = _run('pactl', f'get-{noun}-mute', device)
            muted    = 'yes' in mute_out.lower()
            return {'volume': volume, 'muted': muted}

        elif PLATFORM == 'Darwin':
            key    = 'input' if target == 'input' else 'output'
            volume = int(_run('osascript', '-e',
                              f'{key} volume of (get volume settings)').strip())
            muted  = 'true' in _run('osascript', '-e',
                                    f'{key} muted of (get volume settings)').lower()
            return {'volume': volume, 'muted': muted}

        elif PLATFORM == 'Windows':
            ep    = _get_pycaw_endpoint(target)
            vol   = round(ep.GetMasterVolumeLevelScalar() * 100)
            muted = bool(ep.GetMute())
            return {'volume': vol, 'muted': muted}

    except Exception:
        pass

    return {'volume': None, 'muted': None}


# ── up / down ─────────────────────────────────────────────────────────────────

def volume_up(count=1, target='output'):
    try:
        if PLATFORM == 'Linux':
            noun   = _linux_noun(target)
            device = _linux_device(target)
            cur    = get_volume(target)['volume'] or 0
            _run('pactl', f'set-{noun}-volume', device, f'{min(100, cur + STEP * count)}%')
            return
        elif PLATFORM == 'Darwin':
            key = 'input' if target == 'input' else 'output'
            cur = int(_run('osascript', '-e',
                           f'{key} volume of (get volume settings)').strip())
            _run('osascript', '-e', f'set volume {key} volume {min(100, cur + STEP * count)}')
            return
        elif PLATFORM == 'Windows':
            ep  = _get_pycaw_endpoint(target)
            cur = ep.GetMasterVolumeLevelScalar()
            ep.SetMasterVolumeLevelScalar(min(1.0, cur + STEP * count / 100.0), None)
            return
    except Exception:
        pass
    if target == 'output':
        _media(Key.media_volume_up, MEDIA_REPS * count)


def volume_down(count=1, target='output'):
    try:
        if PLATFORM == 'Linux':
            noun   = _linux_noun(target)
            device = _linux_device(target)
            cur    = get_volume(target)['volume'] or 0
            _run('pactl', f'set-{noun}-volume', device, f'{max(0, cur - STEP * count)}%')
            return
        elif PLATFORM == 'Darwin':
            key = 'input' if target == 'input' else 'output'
            cur = int(_run('osascript', '-e',
                           f'{key} volume of (get volume settings)').strip())
            _run('osascript', '-e', f'set volume {key} volume {max(0, cur - STEP * count)}')
            return
        elif PLATFORM == 'Windows':
            ep  = _get_pycaw_endpoint(target)
            cur = ep.GetMasterVolumeLevelScalar()
            ep.SetMasterVolumeLevelScalar(max(0.0, cur - STEP * count / 100.0), None)
            return
    except Exception:
        pass
    if target == 'output':
        _media(Key.media_volume_down, MEDIA_REPS * count)


# ── mute ──────────────────────────────────────────────────────────────────────

def volume_mute(target='output'):
    try:
        if PLATFORM == 'Linux':
            noun   = _linux_noun(target)
            device = _linux_device(target)
            _run('pactl', f'set-{noun}-mute', device, 'toggle')
            return
        elif PLATFORM == 'Darwin':
            key = 'input' if target == 'input' else 'output'
            _run('osascript', '-e',
                 f'set volume {key} muted (not ({key} muted of (get volume settings)))')
            return
        elif PLATFORM == 'Windows':
            ep = _get_pycaw_endpoint(target)
            ep.SetMute(not ep.GetMute(), None)
            return
    except Exception:
        pass
    if target == 'output':
        _media(Key.media_volume_mute)


# ── entry point ───────────────────────────────────────────────────────────────

if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else ''

    if cmd in ('up', 'down'):
        count  = int(sys.argv[2]) if len(sys.argv) > 2 else 1
        target = sys.argv[3]      if len(sys.argv) > 3 else 'output'
        (volume_up if cmd == 'up' else volume_down)(count, target)
    elif cmd == 'mute':
        target = sys.argv[2] if len(sys.argv) > 2 else 'output'
        volume_mute(target)
    elif cmd == 'get':
        target = sys.argv[2] if len(sys.argv) > 2 else 'output'
        print(json.dumps(get_volume(target)))
    else:
        print(__doc__)
        sys.exit(1)
