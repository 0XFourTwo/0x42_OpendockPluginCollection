#!/usr/bin/env bash
# checkdependencies.sh — verify Node.js + npm modules + Python packages for all plugins

set -euo pipefail

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; RESET='\033[0m'

ok()   { echo -e "${GREEN}[OK]${RESET}    $*"; }
warn() { echo -e "${YELLOW}[WARN]${RESET}  $*"; }
fail() { echo -e "${RED}[FAIL]${RESET}  $*"; ERRORS=$((ERRORS + 1)); }

ERRORS=0
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "=== Mira Plugin Dependency Check ==="
echo "Working dir: $SCRIPT_DIR"
echo ""

# ── Node.js ──────────────────────────────────────────────────────────
echo "--- Runtime ---"
if command -v node &>/dev/null; then
  NODE_VER=$(node --version)
  ok "node $NODE_VER"
else
  fail "node not found — install Node.js 20+ (https://nodejs.org)"
fi

if command -v npm &>/dev/null; then
  NPM_VER=$(npm --version)
  ok "npm $NPM_VER"
else
  fail "npm not found"
fi
echo ""

# ── Python (required by macrosender on Linux) ──────────────────────
echo "--- Python (macrosender / sendkeys.py) ---"
PY_CMD=""
for cmd in python3 python; do
  if command -v "$cmd" &>/dev/null; then PY_CMD="$cmd"; break; fi
done

if [[ -n "$PY_CMD" ]]; then
  PY_VER=$("$PY_CMD" --version 2>&1)
  ok "$PY_CMD ($PY_VER)"

  # python3-xlib — required by macrosender sendkeys.py on Linux
  if "$PY_CMD" -c "from Xlib.ext import xtest" &>/dev/null 2>&1; then
    ok "python3-xlib (Xlib.ext.xtest)"
  else
    warn "python3-xlib not installed — macrosender key injection will fail on Linux"
    warn "  Fix: sudo apt install python3-xlib   OR   pip3 install python-xlib"
  fi
else
  warn "python3 not found — macrosender key injection will be unavailable on Linux"
fi
echo ""

# ── Per-plugin checks — auto-discover *.sdPlugin ─────────────────────
echo "--- Plugin node_modules (auto-discovered) ---"
shopt -s nullglob
PLUGIN_DIRS=("$SCRIPT_DIR"/*.sdPlugin)
shopt -u nullglob

if [[ ${#PLUGIN_DIRS[@]} -eq 0 ]]; then
  warn "No *.sdPlugin directories found in $SCRIPT_DIR"
else
  for dir in "${PLUGIN_DIRS[@]}"; do
    plugin=$(basename "$dir")

    if [[ ! -f "$dir/package.json" ]]; then
      continue   # no package.json → not a Node plugin, skip
    fi

    # Check if plugin.js requires ws
    if [[ -f "$dir/plugin.js" ]] && grep -q "require('ws')" "$dir/plugin.js" 2>/dev/null; then
      ws_path="$dir/node_modules/ws"
      if [[ -d "$ws_path" ]]; then
        ws_ver=""
        if [[ -f "$ws_path/package.json" ]]; then
          ws_ver=$(node -e "try{process.stdout.write(require('$ws_path/package.json').version||'')}catch(e){}" 2>/dev/null || true)
        fi
        ok "$plugin — ws${ws_ver:+ v$ws_ver}"
      else
        fail "$plugin — ws not installed (run: cd '$dir' && npm install)"
      fi
    fi
  done
fi
echo ""

# ── Plugin icons ──────────────────────────────────────────────────────
echo "--- Plugin icons ---"
for dir in "${PLUGIN_DIRS[@]}"; do
  plugin=$(basename "$dir")
  icon="$dir/images/icon.png"
  if [[ -f "$icon" ]]; then
    ok "$plugin — images/icon.png"
  elif [[ -f "$dir/setup.js" ]]; then
    warn "$plugin — icon missing, run: cd '$dir' && node setup.js"
  fi
done
echo ""

# ── Summary ──────────────────────────────────────────────────────────
if [[ $ERRORS -eq 0 ]]; then
  echo -e "${GREEN}All checks passed.${RESET}"
else
  echo -e "${RED}$ERRORS check(s) failed.${RESET}"
  exit 1
fi
