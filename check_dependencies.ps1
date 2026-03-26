#Requires -Version 5.1
<#
.SYNOPSIS
    Checks all dependencies required by the Stream Dock plugins.
    Generates howtofix.bat if anything is missing.
#>

$ErrorActionPreference = 'SilentlyContinue'
$PluginsRoot = $PSScriptRoot

$missing = @()

Write-Host "`n=== Stream Dock Plugin Dependency Checker ===" -ForegroundColor Cyan
Write-Host "Plugins root: $PluginsRoot`n"

# ─────────────────────────────────────────────
# 1. Python
# ─────────────────────────────────────────────
Write-Host "Checking Python..." -NoNewline
$pyCmd = $null
foreach ($cmd in @('python','python3')) {
    $ver = & $cmd --version 2>&1
    if ($LASTEXITCODE -eq 0) { $pyCmd = $cmd; break }
}

if ($pyCmd) {
    $pyVer = & $pyCmd --version 2>&1
    Write-Host " OK  ($pyVer)" -ForegroundColor Green
} else {
    Write-Host " MISSING" -ForegroundColor Red
    $missing += @{
        label  = 'Python 3 is not installed or not in PATH'
        fix    = 'winget install -e --id Python.Python.3.12'
        detail = 'Download from https://www.python.org/downloads/ — tick "Add Python to PATH" during install'
    }
    $pyCmd = 'python'   # assume for later checks
}

# ─────────────────────────────────────────────
# 2. Node.js (Stream Dock bundles its own, but check system too)
# ─────────────────────────────────────────────
Write-Host "Checking Node.js..." -NoNewline
$nodeVer = & node --version 2>&1
if ($LASTEXITCODE -eq 0) {
    Write-Host " OK  ($nodeVer)" -ForegroundColor Green
} else {
    Write-Host " MISSING (Stream Dock bundles Node 20, so system Node is optional)" -ForegroundColor Yellow
}

# ─────────────────────────────────────────────
# 3. Python package: python-xlib  (Linux key injection — not needed on Windows)
# ─────────────────────────────────────────────
# python-xlib is only relevant on Linux; skip this check on Windows/macOS.

# ─────────────────────────────────────────────
# 4. Python package: pynput
# ─────────────────────────────────────────────
Write-Host "Checking Python package 'pynput'..." -NoNewline
$pynput = & $pyCmd -c "import pynput; print(getattr(pynput,'__version__','installed'))" 2>&1
if ($LASTEXITCODE -eq 0 -and $pynput -notmatch 'Error|Traceback') {
    Write-Host " OK  ($pynput)" -ForegroundColor Green
} else {
    Write-Host " MISSING" -ForegroundColor Red
    $missing += @{
        label  = "Python package 'pynput' is not installed"
        fix    = "$pyCmd -m pip install pynput"
        detail = 'Required by: dialactions (scroll/zoom) and volumecontrol (media keys on Windows)'
    }
}

# ─────────────────────────────────────────────
# 4. Python package: pycaw  (Windows volume read/write)
# ─────────────────────────────────────────────
if ($env:OS -like '*Windows*') {
    Write-Host "Checking Python package 'pycaw'..." -NoNewline
    $pycaw = & $pyCmd -c "import pycaw; print(getattr(pycaw,'__version__','installed'))" 2>&1
    if ($LASTEXITCODE -eq 0 -and $pycaw -notmatch 'Error|Traceback') {
        Write-Host " OK  ($pycaw)" -ForegroundColor Green
    } else {
        Write-Host " MISSING" -ForegroundColor Red
        $missing += @{
            label  = "Python package 'pycaw' is not installed"
            fix    = "$pyCmd -m pip install pycaw"
            detail = 'Required by: volumecontrol (read/set actual Windows system volume)'
        }
    }
}

# ─────────────────────────────────────────────
# 6. Python package: tinytuya
# ─────────────────────────────────────────────
Write-Host "Checking Python package 'tinytuya'..." -NoNewline
$tinytuya = & $pyCmd -c "import tinytuya; print(getattr(tinytuya,'version',getattr(tinytuya,'__version__','installed')))" 2>&1
if ($LASTEXITCODE -eq 0 -and $tinytuya -notmatch 'Error|Traceback') {
    Write-Host " OK  ($tinytuya)" -ForegroundColor Green
} else {
    Write-Host " MISSING" -ForegroundColor Red
    $missing += @{
        label  = "Python package 'tinytuya' is not installed"
        fix    = "$pyCmd -m pip install tinytuya"
        detail = 'Required by: ircontrol (IR blaster via Tuya cloud)'
    }
}

# ─────────────────────────────────────────────
# 7. npm 'ws' module per plugin directory
# ─────────────────────────────────────────────
$pluginDirs = Get-ChildItem -Path $PluginsRoot -Directory -Filter '*.sdPlugin'
foreach ($dir in $pluginDirs) {
    $pluginJs = Join-Path $dir.FullName 'plugin.js'
    if (-not (Test-Path $pluginJs)) { continue }   # skip if no plugin.js

    $needsWs = Select-String -Path $pluginJs -Pattern "require\('ws'\)" -Quiet
    if (-not $needsWs) { continue }

    $wsPath = Join-Path $dir.FullName 'node_modules\ws'
    Write-Host "Checking ws module in $($dir.Name)..." -NoNewline
    if (Test-Path $wsPath) {
        $pkgJson = Join-Path $wsPath 'package.json'
        $wsVer   = if (Test-Path $pkgJson) { (Get-Content $pkgJson | ConvertFrom-Json).version } else { '?' }
        Write-Host " OK  (v$wsVer)" -ForegroundColor Green
    } else {
        Write-Host " MISSING" -ForegroundColor Red
        $missing += @{
            label  = "npm 'ws' module missing in $($dir.Name)"
            fix    = "cd /d `"$($dir.FullName)`" && npm install ws"
            detail = 'Required for WebSocket communication with Stream Dock'
        }
    }
}

# ─────────────────────────────────────────────
# Summary
# ─────────────────────────────────────────────
Write-Host ""
if ($missing.Count -eq 0) {
    Write-Host "All dependencies are satisfied. No fixes needed." -ForegroundColor Green
    if (Test-Path (Join-Path $PluginsRoot 'howtofix.bat')) {
        Remove-Item (Join-Path $PluginsRoot 'howtofix.bat')
        Write-Host "(Removed stale howtofix.bat)" -ForegroundColor DarkGray
    }
    exit 0
}

Write-Host "=== Missing dependencies ($($missing.Count)) ===" -ForegroundColor Yellow
foreach ($item in $missing) {
    Write-Host "`n  [$($item.label)]" -ForegroundColor Red
    Write-Host "  Detail : $($item.detail)" -ForegroundColor DarkGray
    Write-Host "  Fix    : $($item.fix)" -ForegroundColor Cyan
}

# ─────────────────────────────────────────────
# Generate howtofix.bat
# ─────────────────────────────────────────────
$batPath = Join-Path $PluginsRoot 'howtofix.bat'
$lines   = @()
$lines  += '@echo off'
$lines  += 'echo ============================================'
$lines  += 'echo  Stream Dock Plugin Dependency Installer'
$lines  += 'echo ============================================'
$lines  += 'echo.'

foreach ($item in $missing) {
    $lines += "echo --- $($item.label) ---"
    $lines += "echo $($item.detail)"
    $lines += $item.fix
    $lines += 'if %ERRORLEVEL% neq 0 echo WARNING: command above may have failed — check output above'
    $lines += 'echo.'
}

$lines += 'echo ============================================'
$lines += 'echo  Done! Re-run check_dependencies.ps1'
$lines += 'echo  to verify everything is installed.'
$lines += 'echo ============================================'
$lines += 'pause'

$lines | Set-Content -Path $batPath -Encoding ASCII

Write-Host "`nCreated: $batPath" -ForegroundColor Cyan
Write-Host "Run howtofix.bat as Administrator to install missing dependencies.`n" -ForegroundColor Yellow
