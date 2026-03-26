#!/usr/bin/env python3
"""
sendkeys.py  key   COMBO    — send a key combination via XTest
sendkeys.py  type  TEXT     — type literal text via XTest
"""
import sys
from Xlib import X, display
from Xlib.ext import xtest
import Xlib.XK

# XF86 media keysym values (from XF86keysym.h) — passed as raw ints to keysym_to_keycode
MEDIA_KEYSYMS = {
    'MUTE':         0x1008FF12,  # XF86AudioMute
    'VOLUMEUP':     0x1008FF13,  # XF86AudioRaiseVolume
    'VOLUP':        0x1008FF13,
    'VOLUMEDOWN':   0x1008FF11,  # XF86AudioLowerVolume
    'VOLDOWN':      0x1008FF11,
    'PLAYPAUSE':    0x1008FF14,  # XF86AudioPlay (acts as play/pause toggle)
    'PLAY':         0x1008FF14,
    'MEDIASTOP':    0x1008FF15,  # XF86AudioStop
    'NEXTTRACK':    0x1008FF17,  # XF86AudioNext
    'NEXT':         0x1008FF17,
    'PREVTRACK':    0x1008FF16,  # XF86AudioPrev
    'PREV':         0x1008FF16,
    'REWIND':       0x1008FF3E,  # XF86AudioRewind
    'FASTFORWARD':  0x1008FF97,  # XF86AudioForward
}

MODIFIER_KEYSYMS = {
    'CTRL':    Xlib.XK.XK_Control_L,
    'CONTROL': Xlib.XK.XK_Control_L,
    'ALT':     Xlib.XK.XK_Alt_L,
    'SHIFT':   Xlib.XK.XK_Shift_L,
    'WIN':     Xlib.XK.XK_Super_L,
    'SUPER':   Xlib.XK.XK_Super_L,
    'META':    Xlib.XK.XK_Super_L,
    'CMD':     Xlib.XK.XK_Super_L,
}

# Map our key names to Xlib XK_ names
KEY_NAME_MAP = {
    'ENTER': 'Return',  'RETURN': 'Return',
    'ESC': 'Escape',    'ESCAPE': 'Escape',
    'TAB': 'Tab',       'SPACE': 'space',
    'BACKSPACE': 'BackSpace', 'BKSP': 'BackSpace', 'BS': 'BackSpace',
    'DELETE': 'Delete', 'DEL': 'Delete',
    'INSERT': 'Insert', 'INS': 'Insert',
    'HOME': 'Home',     'END': 'End',
    'PAGEUP': 'Page_Up',   'PGUP': 'Page_Up',
    'PAGEDOWN': 'Page_Down', 'PGDN': 'Page_Down', 'PGDOWN': 'Page_Down',
    'UP': 'Up', 'DOWN': 'Down', 'LEFT': 'Left', 'RIGHT': 'Right',
    'PRINTSCREEN': 'Print', 'PRTSC': 'Print', 'PRTSCR': 'Print',
    'CAPSLOCK': 'Caps_Lock', 'NUMLOCK': 'Num_Lock', 'SCROLLLOCK': 'Scroll_Lock',
    'PAUSE': 'Pause',   'BREAK': 'Pause',
    'MENU': 'Menu',     'APP': 'Menu',
    **{f'F{i}': f'F{i}' for i in range(1, 25)},
}

def keysym_for(name):
    u = name.upper()
    # Media keys — raw XF86 keysym integers
    if u in MEDIA_KEYSYMS:
        return MEDIA_KEYSYMS[u]
    xk_name = KEY_NAME_MAP.get(u)
    if xk_name:
        sym = getattr(Xlib.XK, 'XK_' + xk_name, None)
        if sym:
            return sym
    # Single character — use lowercase for the physical key
    if len(name) == 1:
        sym = Xlib.XK.string_to_keysym(name.lower())
        if sym:
            return sym
    # Try as-is
    sym = Xlib.XK.string_to_keysym(name)
    if sym:
        return sym
    return None

def send_combo(combo):
    d = display.Display()
    parts = [p.strip() for p in combo.split('+')]

    mod_codes = []
    main_code = None

    for i, part in enumerate(parts):
        u = part.upper()
        if i < len(parts) - 1 and u in MODIFIER_KEYSYMS:
            code = d.keysym_to_keycode(MODIFIER_KEYSYMS[u])
            mod_codes.append(code)
        else:
            sym = keysym_for(part)
            if not sym:
                print(f'ERROR: unknown key "{part}" in combo "{combo}"', file=sys.stderr)
                sys.exit(1)
            main_code = d.keysym_to_keycode(sym)

    if not main_code:
        print(f'ERROR: no main key in combo "{combo}"', file=sys.stderr)
        sys.exit(1)

    for code in mod_codes:
        xtest.fake_input(d, X.KeyPress, code)
    xtest.fake_input(d, X.KeyPress,   main_code)
    xtest.fake_input(d, X.KeyRelease, main_code)
    for code in reversed(mod_codes):
        xtest.fake_input(d, X.KeyRelease, code)
    d.sync()

def send_type(text):
    d = display.Display()
    shift_code = d.keysym_to_keycode(Xlib.XK.XK_Shift_L)
    for char in text:
        sym = Xlib.XK.string_to_keysym(char)
        if not sym:
            continue
        code = d.keysym_to_keycode(sym)
        if not code:
            continue
        # Check if shift is needed (keysym is in shifted position)
        ks0 = d.keycode_to_keysym(code, 0)
        ks1 = d.keycode_to_keysym(code, 1)
        need_shift = (ks0 != sym and ks1 == sym)
        if need_shift:
            xtest.fake_input(d, X.KeyPress, shift_code)
        xtest.fake_input(d, X.KeyPress,   code)
        xtest.fake_input(d, X.KeyRelease, code)
        if need_shift:
            xtest.fake_input(d, X.KeyRelease, shift_code)
    d.sync()

if __name__ == '__main__':
    if len(sys.argv) < 3:
        print('Usage: sendkeys.py key COMBO | sendkeys.py type TEXT', file=sys.stderr)
        sys.exit(1)
    cmd, arg = sys.argv[1], sys.argv[2]
    if cmd == 'key':
        send_combo(arg)
    elif cmd == 'type':
        send_type(arg)
    else:
        print(f'Unknown command: {cmd}', file=sys.stderr)
        sys.exit(1)
