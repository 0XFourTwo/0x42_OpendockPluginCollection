#!/usr/bin/env python3
"""
Stream Dock profile switcher — clicks the profile radio button via UI Automation.

Usage: python switch_profile.py <profile_name>
Example: python switch_profile.py "Scenes 2"
"""
import sys
import subprocess

def switch_profile_ui(profile_name):
    ps = f'''
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$ae = [System.Windows.Automation.AutomationElement]
$root = $ae::RootElement

# Find Stream Dock window (title starts with "Stream Dock")
$cond = [System.Windows.Automation.PropertyCondition]::new($ae::ClassNameProperty, 'StreamDock')
$sd = $root.FindFirst([System.Windows.Automation.TreeScope]::Children, $cond)
if (-not $sd) {{ Write-Error "Stream Dock window not found"; exit 1 }}

# Find the SDRadioButton with matching name
$nameCond = [System.Windows.Automation.PropertyCondition]::new($ae::NameProperty, {repr(profile_name)})
$classCond = [System.Windows.Automation.PropertyCondition]::new($ae::ClassNameProperty, 'SDRadioButton')
$andCond = [System.Windows.Automation.AndCondition]::new($nameCond, $classCond)
$btn = $sd.FindFirst([System.Windows.Automation.TreeScope]::Subtree, $andCond)
if (-not $btn) {{ Write-Error "Profile button '{profile_name}' not found"; exit 1 }}

# Invoke it (click)
$invoke = $btn.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
$invoke.Invoke()
Write-Host "Switched to profile: {profile_name}"
exit 0
'''
    result = subprocess.run(
        ['powershell', '-NoProfile', '-Command', ps],
        capture_output=True, text=True, timeout=10
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or result.stdout.strip())
    return result.stdout.strip()

if __name__ == '__main__':
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)

    profile_name = sys.argv[1]
    try:
        msg = switch_profile_ui(profile_name)
        print(msg)
    except Exception as e:
        print(f'ERROR: {e}', file=sys.stderr)
        sys.exit(1)
