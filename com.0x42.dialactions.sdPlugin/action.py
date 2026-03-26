#!/usr/bin/env python3
"""
Cross-platform input helper for the Dial Actions plugin.
Uses pynput for scroll and zoom events.

Usage:
  python3 action.py scroll  up    <count>
  python3 action.py scroll  down  <count>
  python3 action.py hscroll left  <count>
  python3 action.py hscroll right <count>
  python3 action.py zoom    in    <count>
  python3 action.py zoom    out   <count>
"""

import sys
import platform
from pynput.mouse import Controller as MouseController
from pynput.keyboard import Controller as KeyboardController, Key


def scroll(direction, count):
    mouse = MouseController()
    dy = -count if direction == 'up' else count
    mouse.scroll(0, dy)


def hscroll(direction, count):
    mouse = MouseController()
    dx = count if direction == 'right' else -count
    mouse.scroll(dx, 0)


def zoom(direction, count):
    keyboard = KeyboardController()
    # macOS uses Cmd+=/-, Windows and Linux use Ctrl+=/-
    mod = Key.cmd if platform.system() == 'Darwin' else Key.ctrl
    key = '=' if direction == 'in' else '-'
    with keyboard.pressed(mod):
        for _ in range(count):
            keyboard.press(key)
            keyboard.release(key)


if __name__ == '__main__':
    if len(sys.argv) < 3:
        sys.exit(1)
    action    = sys.argv[1]
    direction = sys.argv[2]
    count     = int(sys.argv[3]) if len(sys.argv) > 3 else 1

    if action == 'scroll':
        scroll(direction, count)
    elif action == 'hscroll':
        hscroll(direction, count)
    elif action == 'zoom':
        zoom(direction, count)
