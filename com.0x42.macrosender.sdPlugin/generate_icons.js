'use strict';
const fs   = require('fs');
const path = require('path');

const OUT = path.join(__dirname, 'images');
if (!fs.existsSync(OUT)) fs.mkdirSync(OUT);

const BG = '#0f0f19';
const C  = '#66AAFF';
const RED = '#FF5566';

function icon(body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72"><rect width="72" height="72" rx="4" fill="${BG}"/>${body}</svg>`;
}
const S = (d, extra='') =>
  `<path d="${d}" stroke="${C}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" fill="none" ${extra}/>`;
const F = (d, color=C) => `<path d="${d}" fill="${color}"/>`;

const icons = {

// ── Playback ──────────────────────────────────────────────────────────────────

'play': icon(
  `<polygon points="20,14 20,58 58,36" fill="${C}"/>`),

'pause': icon(
  `<rect x="16" y="14" width="14" height="44" rx="3" fill="${C}"/>` +
  `<rect x="42" y="14" width="14" height="44" rx="3" fill="${C}"/>`),

'stop': icon(
  `<rect x="16" y="16" width="40" height="40" rx="4" fill="${C}"/>`),

'play-pause': icon(
  `<polygon points="10,16 10,56 33,36" fill="${C}"/>` +
  `<rect x="39" y="16" width="10" height="40" rx="2" fill="${C}"/>` +
  `<rect x="53" y="16" width="10" height="40" rx="2" fill="${C}"/>`),

'record': icon(
  `<circle cx="36" cy="36" r="22" fill="${RED}"/>`),

'skip-next': icon(
  `<polygon points="11,16 11,56 48,36" fill="${C}"/>` +
  `<rect x="52" y="16" width="9" height="40" rx="2" fill="${C}"/>`),

'skip-previous': icon(
  `<polygon points="61,16 61,56 24,36" fill="${C}"/>` +
  `<rect x="11" y="16" width="9" height="40" rx="2" fill="${C}"/>`),

'skip-forward': icon(
  `<polygon points="9,16 9,56 36,36" fill="${C}"/>` +
  `<polygon points="36,16 36,56 63,36" fill="${C}"/>`),

'skip-backward': icon(
  `<polygon points="63,16 63,56 36,36" fill="${C}"/>` +
  `<polygon points="36,16 36,56 9,36" fill="${C}"/>`),

'shuffle': icon(
  S('M 12 24 C 34 24 38 48 60 48') +
  S('M 12 48 C 34 48 38 24 60 24') +
  `<polygon points="56,18 66,24 56,30" fill="${C}"/>` +
  `<polygon points="56,42 66,48 56,54" fill="${C}"/>`),

'repeat': icon(
  S('M 20 20 L 52 20 Q 60 20 60 28 L 60 44 Q 60 52 52 52 L 28 52') +
  `<polygon points="22,44 12,52 22,60" fill="${C}"/>` +
  `<polygon points="18,12 28,20 18,28" fill="${C}"/>`),

// ── Navigation ────────────────────────────────────────────────────────────────

'arrow-left': icon(
  `<polygon points="56,14 56,58 18,36" fill="${C}"/>`),

'arrow-right': icon(
  `<polygon points="16,14 16,58 54,36" fill="${C}"/>`),

'arrow-up': icon(
  `<polygon points="14,56 36,16 58,56" fill="${C}"/>`),

'arrow-down': icon(
  `<polygon points="14,16 36,56 58,16" fill="${C}"/>`),

'home': icon(
  F('M 36 12 L 62 34 L 54 34 L 54 62 L 44 62 L 44 46 L 28 46 L 28 62 L 18 62 L 18 34 L 10 34 Z')),

'end': icon(
  `<line x1="10" y1="36" x2="48" y2="36" stroke="${C}" stroke-width="5" stroke-linecap="round"/>` +
  `<polygon points="42,22 62,36 42,50" fill="${C}"/>` +
  `<rect x="59" y="22" width="5" height="28" rx="1" fill="${C}"/>`),

'page-up': icon(
  `<polygon points="14,46 36,20 58,46" fill="${C}"/>` +
  `<rect x="20" y="50" width="32" height="6" rx="2" fill="${C}"/>`),

'page-down': icon(
  `<polygon points="14,26 36,52 58,26" fill="${C}"/>` +
  `<rect x="20" y="16" width="32" height="6" rx="2" fill="${C}"/>`),

// ── Keyboard keys ─────────────────────────────────────────────────────────────

'delete': icon(
  F('M 18 36 L 32 20 L 62 20 L 62 52 L 32 52 Z') +
  `<line x1="40" y1="28" x2="56" y2="44" stroke="${BG}" stroke-width="4.5" stroke-linecap="round"/>` +
  `<line x1="56" y1="28" x2="40" y2="44" stroke="${BG}" stroke-width="4.5" stroke-linecap="round"/>`),

'insert': icon(
  `<rect x="14" y="14" width="44" height="44" rx="4" stroke="${C}" stroke-width="3.5" fill="${BG}"/>` +
  `<line x1="36" y1="24" x2="36" y2="48" stroke="${C}" stroke-width="4.5" stroke-linecap="round"/>` +
  `<line x1="24" y1="36" x2="48" y2="36" stroke="${C}" stroke-width="4.5" stroke-linecap="round"/>`),

'break': icon(
  `<rect x="14" y="14" width="44" height="44" rx="4" stroke="${C}" stroke-width="3.5" fill="${BG}"/>` +
  `<rect x="22" y="22" width="10" height="28" rx="2" fill="${C}"/>` +
  `<rect x="40" y="22" width="10" height="28" rx="2" fill="${C}"/>`),

// ── System ────────────────────────────────────────────────────────────────────

'lock-screen': icon(
  S('M 22 36 L 22 26 A 14 14 0 0 1 50 26 L 50 36') +
  `<rect x="14" y="36" width="44" height="28" rx="4" fill="${C}"/>` +
  `<circle cx="36" cy="48" r="5" fill="${BG}"/>` +
  `<rect x="33" y="48" width="6" height="8" rx="1" fill="${BG}"/>`),

'close-app': icon(
  `<circle cx="36" cy="36" r="22" stroke="${RED}" stroke-width="4.5" fill="none"/>` +
  `<line x1="24" y1="24" x2="48" y2="48" stroke="${RED}" stroke-width="4.5" stroke-linecap="round"/>` +
  `<line x1="48" y1="24" x2="24" y2="48" stroke="${RED}" stroke-width="4.5" stroke-linecap="round"/>`),

'switch-apps': icon(
  `<rect x="8" y="12" width="32" height="24" rx="3" stroke="${C}" stroke-width="3.5" fill="${BG}"/>` +
  `<line x1="8" y1="20" x2="40" y2="20" stroke="${C}" stroke-width="3"/>` +
  `<rect x="32" y="36" width="32" height="24" rx="3" stroke="${C}" stroke-width="3.5" fill="${BG}"/>` +
  `<line x1="32" y1="44" x2="64" y2="44" stroke="${C}" stroke-width="3"/>` +
  S('M 40 24 Q 56 24 56 36')),

'mute': icon(
  F('M 12 28 L 12 44 L 24 44 L 38 56 L 38 16 L 24 28 Z') +
  `<line x1="48" y1="24" x2="64" y2="40" stroke="${RED}" stroke-width="5" stroke-linecap="round"/>` +
  `<line x1="64" y1="24" x2="48" y2="40" stroke="${RED}" stroke-width="5" stroke-linecap="round"/>`),

'screenshot': icon(
  `<rect x="10" y="22" width="52" height="38" rx="5" stroke="${C}" stroke-width="4" fill="${BG}"/>` +
  `<rect x="24" y="14" width="14" height="10" rx="3" stroke="${C}" stroke-width="3.5" fill="${BG}"/>` +
  `<circle cx="36" cy="41" r="10" stroke="${C}" stroke-width="3.5" fill="${BG}"/>` +
  `<circle cx="36" cy="41" r="4.5" fill="${C}"/>`),

'screenshot-delay': icon(
  `<rect x="8" y="24" width="38" height="30" rx="4" stroke="${C}" stroke-width="3.5" fill="${BG}"/>` +
  `<rect x="18" y="16" width="12" height="10" rx="2" stroke="${C}" stroke-width="3" fill="${BG}"/>` +
  `<circle cx="27" cy="39" r="7" stroke="${C}" stroke-width="3" fill="${BG}"/>` +
  `<circle cx="27" cy="39" r="3" fill="${C}"/>` +
  `<circle cx="55" cy="52" r="13" stroke="${C}" stroke-width="3.5" fill="${BG}"/>` +
  `<line x1="55" y1="46" x2="55" y2="52" stroke="${C}" stroke-width="3" stroke-linecap="round"/>` +
  `<line x1="55" y1="52" x2="61" y2="57" stroke="${C}" stroke-width="3" stroke-linecap="round"/>`),

'partial-screenshot': icon(
  `<rect x="8" y="8" width="46" height="46" rx="2" stroke="${C}" stroke-width="3.5" fill="none" stroke-dasharray="6,4"/>` +
  `<rect x="40" y="44" width="26" height="20" rx="3" fill="${BG}" stroke="${C}" stroke-width="3"/>` +
  `<rect x="44" y="40" width="9" height="6" rx="1" fill="${BG}" stroke="${C}" stroke-width="2.5"/>` +
  `<circle cx="53" cy="54" r="5" stroke="${C}" stroke-width="2.5" fill="${BG}"/>` +
  `<circle cx="53" cy="54" r="2.5" fill="${C}"/>`),

'task-manager': icon(
  `<rect x="10" y="10" width="52" height="52" rx="4" stroke="${C}" stroke-width="3.5" fill="${BG}"/>` +
  `<line x1="10" y1="24" x2="62" y2="24" stroke="${C}" stroke-width="3.5"/>` +
  `<rect x="16" y="50" width="8" height="8" rx="1" fill="${C}"/>` +
  `<rect x="27" y="38" width="8" height="20" rx="1" fill="${C}"/>` +
  `<rect x="38" y="44" width="8" height="14" rx="1" fill="${C}"/>` +
  `<rect x="49" y="30" width="8" height="28" rx="1" fill="${C}"/>`),

// ── Editing ───────────────────────────────────────────────────────────────────

'copy': icon(
  `<rect x="16" y="22" width="24" height="30" rx="3" stroke="${C}" stroke-width="4" fill="${BG}"/>` +
  `<rect x="26" y="28" width="24" height="30" rx="3" fill="${BG}" stroke="${C}" stroke-width="4"/>`),

'paste': icon(
  `<rect x="18" y="24" width="32" height="36" rx="3" stroke="${C}" stroke-width="4" fill="${BG}"/>` +
  `<path d="M 28 24 L 28 18 L 44 18 L 44 24" stroke="${C}" stroke-width="3.5" fill="none" stroke-linecap="round"/>` +
  `<line x1="25" y1="36" x2="43" y2="36" stroke="${C}" stroke-width="3" stroke-linecap="round"/>` +
  `<line x1="25" y1="44" x2="43" y2="44" stroke="${C}" stroke-width="3" stroke-linecap="round"/>` +
  `<line x1="25" y1="52" x2="36" y2="52" stroke="${C}" stroke-width="3" stroke-linecap="round"/>`),

'copy-paste': icon(
  `<rect x="8" y="20" width="22" height="28" rx="2" stroke="${C}" stroke-width="3.5" fill="${BG}"/>` +
  `<line x1="34" y1="34" x2="48" y2="34" stroke="${C}" stroke-width="4" stroke-linecap="round"/>` +
  `<polygon points="46,27 56,34 46,41" fill="${C}"/>` +
  `<rect x="42" y="24" width="22" height="28" rx="2" fill="${BG}" stroke="${C}" stroke-width="3.5"/>`),

'cut': icon(
  S('M 20 18 L 50 50') +
  S('M 50 18 L 20 50') +
  `<circle cx="16" cy="54" r="8" stroke="${C}" stroke-width="4" fill="${BG}"/>` +
  `<circle cx="54" cy="54" r="8" stroke="${C}" stroke-width="4" fill="${BG}"/>`),

'undo': icon(
  S('M 54 26 C 54 12 14 12 14 36 L 14 46') +
  `<polygon points="6,40 14,52 22,40" fill="${C}"/>`),

'redo': icon(
  S('M 18 26 C 18 12 58 12 58 36 L 58 46') +
  `<polygon points="66,40 58,52 50,40" fill="${C}"/>`),

'save': icon(
  // floppy disk body (with clipped top-right corner)
  `<polygon points="14,10 46,10 58,22 58,62 14,62" fill="${C}" rx="3"/>` +
  // cut-corner triangle (dark)
  `<polygon points="46,10 58,10 58,22" fill="${BG}"/>` +
  // label area (top strip)
  `<rect x="19" y="14" width="22" height="15" rx="1" fill="${BG}" opacity="0.5"/>` +
  // label lines (simulate text)
  `<line x1="22" y1="19" x2="38" y2="19" stroke="${C}" stroke-width="1.5" opacity="0.6"/>` +
  `<line x1="22" y1="23" x2="35" y2="23" stroke="${C}" stroke-width="1.5" opacity="0.6"/>` +
  // metal shutter / read window at bottom
  `<rect x="22" y="44" width="22" height="14" rx="2" fill="${BG}" opacity="0.55"/>`),

'select-all': icon(
  `<rect x="12" y="12" width="48" height="48" rx="2" stroke="${C}" stroke-width="3.5" fill="none" stroke-dasharray="6,4"/>` +
  `<polyline points="22,36 30,46 50,24" stroke="${C}" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`),

// ── View ──────────────────────────────────────────────────────────────────────

'zoom-in': icon(
  `<circle cx="30" cy="30" r="18" stroke="${C}" stroke-width="4.5" fill="none"/>` +
  `<line x1="44" y1="44" x2="60" y2="60" stroke="${C}" stroke-width="5" stroke-linecap="round"/>` +
  `<line x1="22" y1="30" x2="38" y2="30" stroke="${C}" stroke-width="4.5" stroke-linecap="round"/>` +
  `<line x1="30" y1="22" x2="30" y2="38" stroke="${C}" stroke-width="4.5" stroke-linecap="round"/>`),

'zoom-out': icon(
  `<circle cx="30" cy="30" r="18" stroke="${C}" stroke-width="4.5" fill="none"/>` +
  `<line x1="44" y1="44" x2="60" y2="60" stroke="${C}" stroke-width="5" stroke-linecap="round"/>` +
  `<line x1="22" y1="30" x2="38" y2="30" stroke="${C}" stroke-width="4.5" stroke-linecap="round"/>`),

'find': icon(
  `<circle cx="30" cy="30" r="18" stroke="${C}" stroke-width="4.5" fill="none"/>` +
  `<line x1="44" y1="44" x2="60" y2="60" stroke="${C}" stroke-width="5" stroke-linecap="round"/>`),

'refresh': icon(
  S('M 56 22 A 22 22 0 1 0 58 40') +
  `<polygon points="48,12 60,22 50,32" fill="${C}"/>`),

'minimize': icon(
  `<rect x="10" y="14" width="52" height="44" rx="4" stroke="${C}" stroke-width="3.5" fill="${BG}"/>` +
  `<line x1="10" y1="26" x2="62" y2="26" stroke="${C}" stroke-width="3.5"/>` +
  `<line x1="20" y1="44" x2="52" y2="44" stroke="${C}" stroke-width="5" stroke-linecap="round"/>`),

'maximize': icon(
  `<rect x="10" y="14" width="52" height="44" rx="4" stroke="${C}" stroke-width="3.5" fill="${BG}"/>` +
  `<line x1="10" y1="26" x2="62" y2="26" stroke="${C}" stroke-width="3.5"/>` +
  `<rect x="20" y="32" width="32" height="22" rx="2" stroke="${C}" stroke-width="3" fill="${BG}"/>`),

'fullscreen': icon(
  S('M 10 28 L 10 10 L 28 10') +
  `<polygon points="10,10 24,10 10,24" fill="${C}"/>` +
  S('M 62 28 L 62 10 L 44 10') +
  `<polygon points="62,10 48,10 62,24" fill="${C}"/>` +
  S('M 10 44 L 10 62 L 28 62') +
  `<polygon points="10,62 24,62 10,48" fill="${C}"/>` +
  S('M 62 44 L 62 62 L 44 62') +
  `<polygon points="62,62 48,62 62,48" fill="${C}"/>`),

// ── Volume / Brightness ───────────────────────────────────────────────────────

'volume-up': icon(
  F('M 12 28 L 12 44 L 24 44 L 38 56 L 38 16 L 24 28 Z') +
  S('M 44 26 Q 56 36 44 46') +
  S('M 50 20 Q 66 36 50 52')),

'volume-down': icon(
  F('M 12 28 L 12 44 L 24 44 L 38 56 L 38 16 L 24 28 Z') +
  S('M 44 26 Q 56 36 44 46')),

'brightness-up': icon(
  `<circle cx="36" cy="36" r="11" fill="${C}"/>` +
  `<line x1="36" y1="10" x2="36" y2="20" stroke="${C}" stroke-width="4" stroke-linecap="round"/>` +
  `<line x1="36" y1="52" x2="36" y2="62" stroke="${C}" stroke-width="4" stroke-linecap="round"/>` +
  `<line x1="10" y1="36" x2="20" y2="36" stroke="${C}" stroke-width="4" stroke-linecap="round"/>` +
  `<line x1="52" y1="36" x2="62" y2="36" stroke="${C}" stroke-width="4" stroke-linecap="round"/>` +
  `<line x1="18" y1="18" x2="26" y2="26" stroke="${C}" stroke-width="4" stroke-linecap="round"/>` +
  `<line x1="46" y1="46" x2="54" y2="54" stroke="${C}" stroke-width="4" stroke-linecap="round"/>` +
  `<line x1="54" y1="18" x2="46" y2="26" stroke="${C}" stroke-width="4" stroke-linecap="round"/>` +
  `<line x1="26" y1="46" x2="18" y2="54" stroke="${C}" stroke-width="4" stroke-linecap="round"/>`),

'brightness-down': icon(
  `<circle cx="36" cy="36" r="11" stroke="${C}" stroke-width="4" fill="${BG}"/>` +
  `<line x1="36" y1="10" x2="36" y2="20" stroke="${C}" stroke-width="4" stroke-linecap="round"/>` +
  `<line x1="36" y1="52" x2="36" y2="62" stroke="${C}" stroke-width="4" stroke-linecap="round"/>` +
  `<line x1="10" y1="36" x2="20" y2="36" stroke="${C}" stroke-width="4" stroke-linecap="round"/>` +
  `<line x1="52" y1="36" x2="62" y2="36" stroke="${C}" stroke-width="4" stroke-linecap="round"/>` +
  `<line x1="18" y1="18" x2="26" y2="26" stroke="${C}" stroke-width="4" stroke-linecap="round"/>` +
  `<line x1="46" y1="46" x2="54" y2="54" stroke="${C}" stroke-width="4" stroke-linecap="round"/>` +
  `<line x1="54" y1="18" x2="46" y2="26" stroke="${C}" stroke-width="4" stroke-linecap="round"/>` +
  `<line x1="26" y1="46" x2="18" y2="54" stroke="${C}" stroke-width="4" stroke-linecap="round"/>`),

// ── Additional ────────────────────────────────────────────────────────────────

'sleep': icon(
  `<path fill-rule="evenodd" d="M 10 36 a 22 22 0 1 1 44 0 a 22 22 0 1 1 -44 0 M 22 36 a 18 18 0 1 0 36 0 a 18 18 0 1 0 -36 0" fill="${C}" transform="translate(4,0)"/>`),

'game': icon(
  F('M 12 28 Q 12 20 22 20 L 50 20 Q 60 20 60 28 L 60 44 Q 60 52 52 52 Q 46 52 42 46 L 30 46 Q 26 52 20 52 Q 12 52 12 44 Z') +
  `<rect x="18" y="31" width="12" height="5" rx="1" fill="${BG}"/>` +
  `<rect x="22" y="27" width="4" height="13" rx="1" fill="${BG}"/>` +
  `<circle cx="44" cy="30" r="3" fill="${BG}"/>` +
  `<circle cx="50" cy="36" r="3" fill="${BG}"/>` +
  `<circle cx="44" cy="42" r="3" fill="${BG}"/>` +
  `<circle cx="38" cy="36" r="3" fill="${BG}"/>`),

'terminal': icon(
  `<rect x="10" y="14" width="52" height="44" rx="4" stroke="${C}" stroke-width="3.5" fill="${BG}"/>` +
  `<polyline points="18,30 30,36 18,42" stroke="${C}" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` +
  `<line x1="34" y1="44" x2="54" y2="44" stroke="${C}" stroke-width="4" stroke-linecap="round"/>`),

'new-file': icon(
  `<path d="M 18 10 L 18 62 L 54 62 L 54 26 L 40 10 Z" stroke="${C}" stroke-width="3.5" fill="${BG}"/>` +
  `<polyline points="40,10 40,26 54,26" stroke="${C}" stroke-width="3.5" fill="none" stroke-linejoin="round"/>` +
  `<line x1="27" y1="44" x2="45" y2="44" stroke="${C}" stroke-width="3.5" stroke-linecap="round"/>` +
  `<line x1="36" y1="35" x2="36" y2="53" stroke="${C}" stroke-width="3.5" stroke-linecap="round"/>`),

'find-replace': icon(
  `<circle cx="26" cy="28" r="14" stroke="${C}" stroke-width="4" fill="none"/>` +
  `<line x1="36" y1="38" x2="44" y2="46" stroke="${C}" stroke-width="4.5" stroke-linecap="round"/>` +
  `<line x1="42" y1="44" x2="60" y2="44" stroke="${C}" stroke-width="4" stroke-linecap="round"/>` +
  `<line x1="56" y1="36" x2="64" y2="44" stroke="${C}" stroke-width="4" stroke-linecap="round"/>` +
  `<line x1="64" y1="44" x2="56" y2="52" stroke="${C}" stroke-width="4" stroke-linecap="round"/>`),

'microphone': icon(
  `<rect x="26" y="10" width="20" height="28" rx="10" stroke="${C}" stroke-width="4" fill="${BG}"/>` +
  S('M 16 36 Q 16 56 36 56 Q 56 56 56 36') +
  `<line x1="36" y1="56" x2="36" y2="64" stroke="${C}" stroke-width="4" stroke-linecap="round"/>` +
  `<line x1="24" y1="64" x2="48" y2="64" stroke="${C}" stroke-width="4" stroke-linecap="round"/>`),

'microphone-off': icon(
  `<rect x="26" y="10" width="20" height="28" rx="10" stroke="${C}" stroke-width="4" fill="${BG}"/>` +
  S('M 16 36 Q 16 56 36 56 Q 56 56 56 36') +
  `<line x1="36" y1="56" x2="36" y2="64" stroke="${C}" stroke-width="4" stroke-linecap="round"/>` +
  `<line x1="24" y1="64" x2="48" y2="64" stroke="${C}" stroke-width="4" stroke-linecap="round"/>` +
  `<line x1="14" y1="14" x2="58" y2="58" stroke="${RED}" stroke-width="5" stroke-linecap="round"/>`),

'headphones': icon(
  S('M 12 38 Q 12 12 36 12 Q 60 12 60 38') +
  `<rect x="8" y="36" width="10" height="20" rx="4" stroke="${C}" stroke-width="4" fill="${BG}"/>` +
  `<rect x="54" y="36" width="10" height="20" rx="4" stroke="${C}" stroke-width="4" fill="${BG}"/>`),

'calculator': icon(
  `<rect x="14" y="10" width="44" height="52" rx="5" stroke="${C}" stroke-width="3.5" fill="${BG}"/>` +
  `<rect x="20" y="18" width="32" height="10" rx="2" stroke="${C}" stroke-width="2.5" fill="${BG}"/>` +
  `<circle cx="25" cy="38" r="3" fill="${C}"/>` +
  `<circle cx="36" cy="38" r="3" fill="${C}"/>` +
  `<circle cx="47" cy="38" r="3" fill="${C}"/>` +
  `<circle cx="25" cy="48" r="3" fill="${C}"/>` +
  `<circle cx="36" cy="48" r="3" fill="${C}"/>` +
  `<circle cx="47" cy="48" r="3" fill="${C}"/>` +
  `<circle cx="25" cy="56" r="3" fill="${C}"/>` +
  `<rect x="33" y="53" width="18" height="6" rx="3" fill="${C}"/>`),

'email': icon(
  `<rect x="8" y="18" width="56" height="38" rx="4" stroke="${C}" stroke-width="3.5" fill="${BG}"/>` +
  `<polyline points="8,22 36,42 64,22" stroke="${C}" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`),

'calendar': icon(
  `<rect x="10" y="16" width="52" height="48" rx="4" stroke="${C}" stroke-width="3.5" fill="${BG}"/>` +
  `<line x1="10" y1="30" x2="62" y2="30" stroke="${C}" stroke-width="3.5"/>` +
  `<line x1="24" y1="10" x2="24" y2="22" stroke="${C}" stroke-width="4" stroke-linecap="round"/>` +
  `<line x1="48" y1="10" x2="48" y2="22" stroke="${C}" stroke-width="4" stroke-linecap="round"/>` +
  `<circle cx="22" cy="42" r="3" fill="${C}"/>` +
  `<circle cx="36" cy="42" r="3" fill="${C}"/>` +
  `<circle cx="50" cy="42" r="3" fill="${C}"/>` +
  `<circle cx="22" cy="54" r="3" fill="${C}"/>` +
  `<circle cx="36" cy="54" r="3" fill="${C}"/>`),

'sleep': icon(
  `<path fill-rule="evenodd" d="M 12 36 a 24 24 0 1 1 48 0 a 24 24 0 1 1 -48 0 M 24 36 a 20 20 0 1 0 40 0 a 20 20 0 1 0 -40 0" fill="${C}" transform="translate(4,0)"/>`),

'open-link': icon(
  `<polyline points="30,12 12,12 12,60 60,60 60,42" stroke="${C}" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` +
  `<polyline points="42,12 60,12 60,30" stroke="${C}" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` +
  `<line x1="60" y1="12" x2="32" y2="40" stroke="${C}" stroke-width="4" stroke-linecap="round"/>`),

'settings': icon(
  `<circle cx="36" cy="36" r="10" stroke="${C}" stroke-width="4" fill="${BG}"/>` +
  `<circle cx="36" cy="36" r="22" stroke="${C}" stroke-width="3.5" fill="none" stroke-dasharray="7 7" stroke-dashoffset="3.5"/>`),

'bold': icon(
  S('M 22 14 L 22 58') +
  S('M 22 14 L 40 14 Q 52 14 52 26 Q 52 36 40 36 L 22 36') +
  S('M 22 36 L 42 36 Q 56 36 56 47 Q 56 58 42 58 L 22 58')),

'strikethrough': icon(
  `<line x1="12" y1="36" x2="60" y2="36" stroke="${C}" stroke-width="5" stroke-linecap="round"/>` +
  S('M 24 20 L 38 20 Q 52 20 52 30 Q 52 36 40 36') +
  S('M 32 36 Q 20 36 20 46 Q 20 56 34 56 L 48 56')),

'align-left': icon(
  `<line x1="12" y1="22" x2="60" y2="22" stroke="${C}" stroke-width="4.5" stroke-linecap="round"/>` +
  `<line x1="12" y1="32" x2="44" y2="32" stroke="${C}" stroke-width="4.5" stroke-linecap="round"/>` +
  `<line x1="12" y1="42" x2="60" y2="42" stroke="${C}" stroke-width="4.5" stroke-linecap="round"/>` +
  `<line x1="12" y1="52" x2="36" y2="52" stroke="${C}" stroke-width="4.5" stroke-linecap="round"/>`),

};

// deduplicate key 'sleep' (appeared twice) — last definition wins, already handled by JS object
Object.entries(icons).forEach(([name, svg]) => {
  const file = path.join(OUT, `macro-${name}.svg`);
  fs.writeFileSync(file, svg, 'utf8');
});
console.log(`Generated ${Object.keys(icons).length} icons in ${OUT}`);
