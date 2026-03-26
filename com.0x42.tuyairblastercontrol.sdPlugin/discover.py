#!/usr/bin/env python3
"""
discover.py — Discover Tuya IR devices, remotes and keys.

USAGE — human-readable
-----------------------
  # List all IR-capable devices in your project
  python3 discover.py <region> <access_id> <access_secret>

  # List all remotes for a specific IR blaster
  python3 discover.py <region> <access_id> <access_secret> <device_id>

  # Find a remote by name
  python3 discover.py <region> <access_id> <access_secret> <device_id> \
                      --remote "Living Room TV"

  # Find a key by name (across all remotes)
  python3 discover.py <region> <access_id> <access_secret> <device_id> \
                      --key "Power"

  # Find a key by name within a specific remote
  python3 discover.py <region> <access_id> <access_secret> <device_id> \
                      --remote "Living Room TV" --key "Power"

USAGE — JSON (called by plugin.js)
-----------------------------------
  python3 discover.py <region> <access_id> <access_secret> --json-devices
  python3 discover.py <region> <access_id> <access_secret> <device_id> --json-remotes
  python3 discover.py <region> <access_id> <access_secret> <device_id> <remote_id> --json-keys

OPTIONS
-------
  --debug   Print detailed request/response logs to stderr.

ARGUMENTS
---------
  region      Tuya data-centre region: eu | us | cn | in | sg
  access_id   Client ID from the Tuya IoT Platform console
  access_secret  Client Secret from the Tuya IoT Platform console
  device_id   Virtual ID of your IR blaster

TUYA API SETUP
--------------
  1. Go to https://iot.tuya.com → Cloud → Create Cloud Project.
  2. Subscribe to API Products: IoT Core + IR Control Hub.
  3. Copy Access ID and Access Secret from the project Overview tab.
  4. Link your Smart Life / Tuya app account in Cloud → Devices.
  5. Find device Virtual IDs in Smart Life: tap device → ··· → Device Info.

EXAMPLES
--------
  # See all remotes and keys under device abc123
  python3 discover.py eu MY_ID MY_SECRET abc123

  # Find the remote_id for "My TV"
  python3 discover.py eu MY_ID MY_SECRET abc123 --remote "My TV"

  # Find which remote has a "Mute" key
  python3 discover.py eu MY_ID MY_SECRET abc123 --key "Mute"

  # JSON output for plugin use
  python3 discover.py eu MY_ID MY_SECRET abc123 remote456 --json-keys
"""

import sys
import json

_debug = False


def vlog(*args):
    if _debug:
        print('[discover.py]', *args, file=sys.stderr)


def build_cloud(region, access_id, access_secret):
    import tinytuya
    cloud = tinytuya.Cloud(
        apiRegion=region,
        apiKey=access_id,
        apiSecret=access_secret,
    )
    _orig = cloud.cloudrequest
    def _logged(url, action=None, post=None, query=None):
        method = 'POST' if post is not None else 'GET'
        vlog(f'>>> {method} {url}')
        if post is not None:
            vlog(f'    body: {json.dumps(post)}')
        result = _orig(url, action=action, post=post, query=query)
        vlog(f'<<< success={result.get("success") if result else None} code={result.get("code") if result else None}')
        if result and not result.get('success'):
            vlog(f'    error: {result.get("msg") or result}')
        return result
    cloud.cloudrequest = _logged
    return cloud


def get_remotes(cloud, device_id):
    result = cloud.cloudrequest(f'/v2.0/infrareds/{device_id}/remotes')
    if not result or not result.get('success'):
        print('Error fetching remotes:', result, file=sys.stderr)
        sys.exit(1)
    return result.get('result', [])


def get_keys(cloud, device_id, remote_id):
    result = cloud.cloudrequest(
        f'/v2.0/infrareds/{device_id}/remotes/{remote_id}/keys'
    )
    if not result or not result.get('success'):
        return []
    return result.get('result', {}).get('key_list', [])


# ── JSON modes (called by plugin.js) ─────────────────────────────────

def cmd_json_devices(cloud):
    """List all IoT devices in the project."""
    endpoints = [
        '/v1.0/iot-03/devices?page_size=100',
        '/v2.0/cloud/thing/list?page_size=100&page_num=1',
    ]

    result = None
    for ep in endpoints:
        result = cloud.cloudrequest(ep)
        if result and result.get('success'):
            break

    if not result or not result.get('success'):
        raw_msg = (result.get('msg', '') or result.get('code', '')) if result else ''
        raw_msg = str(raw_msg)
        if 'permission' in raw_msg.lower() or 'space' in raw_msg.lower() or (result and result.get('code') in (1002, 2406)):
            msg = (
                'Permission denied. In the Tuya console go to '
                'Cloud → My Cloud Project → API Products and subscribe to '
                '"IoT Core". Then re-authorise your project.'
            )
        else:
            msg = raw_msg or 'no response'
        print(json.dumps({'ok': False, 'error': msg}))
        return

    raw = result.get('result', {})
    device_list = raw.get('list', raw) if isinstance(raw, dict) else raw
    if not isinstance(device_list, list):
        device_list = []

    out = [{'id': d.get('id', ''), 'name': d.get('name', d.get('id', ''))}
           for d in device_list if d.get('id')]
    print(json.dumps({'ok': True, 'devices': out}))


def cmd_json_remotes(cloud, device_id):
    """List remotes for a device."""
    remotes = get_remotes(cloud, device_id)
    out = [{'id': r.get('remote_id', ''), 'name': r.get('remote_name', '')}
           for r in remotes]
    print(json.dumps({'ok': True, 'remotes': out}))


def cmd_json_keys(cloud, device_id, remote_id):
    """List keys for a remote."""
    key_list = get_keys(cloud, device_id, remote_id)
    out = [{'id':   k.get('key_id', k.get('key', '')),
            'name': k.get('key_name', '')}
           for k in key_list]
    print(json.dumps({'ok': True, 'keys': out}))


# ── Human-readable modes ──────────────────────────────────────────────

def cmd_list(cloud, device_id):
    for remote in get_remotes(cloud, device_id):
        remote_id   = remote.get('remote_id', '?')
        remote_name = remote.get('remote_name', '?')
        cat_id      = remote.get('category_id', '?')
        print(f'Remote      : {remote_name}')
        print(f'  remote_id   : {remote_id}')
        print(f'  category_id : {cat_id}')
        key_list = get_keys(cloud, device_id, remote_id)
        if not key_list:
            print('  (no keys)')
        else:
            print('  Keys:')
            for key in key_list:
                key_code    = key.get('key', '')
                key_id      = key.get('key_id', '')
                key_name    = key.get('key_name', '?')
                is_standard = key.get('standard_key', True)
                print(f'    {key_name:<28} key: {key_code:<20} key_id: {key_id:<12} standard: {is_standard}')
        print()


def cmd_remote(cloud, device_id, remote_name):
    needle = remote_name.lower()
    found  = [r for r in get_remotes(cloud, device_id)
              if r.get('remote_name', '').lower() == needle]
    if not found:
        print(f'No remote found with name "{remote_name}"')
        sys.exit(1)
    for r in found:
        print(f'Remote      : {r.get("remote_name")}')
        print(f'remote_id   : {r.get("remote_id")}')
        print(f'category_id : {r.get("category_id")}')
        print()


def cmd_key(cloud, device_id, key_name, remote_name=None):
    needle = key_name.lower()
    found  = []
    for remote in get_remotes(cloud, device_id):
        rid  = remote.get('remote_id', '?')
        rnam = remote.get('remote_name', '?')
        if remote_name and rnam.lower() != remote_name.lower():
            continue
        for key in get_keys(cloud, device_id, rid):
            name     = key.get('key_name', '')
            key_code = key.get('key', '')
            key_id   = key.get('key_id', '')
            if name.lower() == needle:
                found.append((rnam, rid, name, key_code, key_id))
    if not found:
        scope = f' in remote "{remote_name}"' if remote_name else ''
        print(f'No key found with name "{key_name}"{scope}')
        sys.exit(1)
    for rnam, rid, name, key_code, key_id in found:
        print(f'Remote    : {rnam}  (remote_id: {rid})')
        print(f'Key       : {name}')
        print(f'key       : {key_code}')
        print(f'key_id    : {key_id}')
        print()


# ── Argument parsing ──────────────────────────────────────────────────

def parse_args(argv):
    argv = [a for a in argv if a != '--debug']

    if len(argv) < 4:
        print(__doc__)
        sys.exit(1)

    region, access_id, access_secret = argv[1], argv[2], argv[3]
    rest = argv[4:]

    if '--json-devices' in rest:
        return region, access_id, access_secret, None, 'json-devices', None, None, None

    if len(rest) == 0:
        return region, access_id, access_secret, None, 'human', None, None, None

    device_id = rest[0]
    rest = rest[1:]

    if '--json-remotes' in rest:
        return region, access_id, access_secret, device_id, 'json-remotes', None, None, None

    if '--json-keys' in rest:
        idx       = rest.index('--json-keys')
        remote_id = rest[idx - 1] if idx > 0 else (rest[0] if rest else '')
        return region, access_id, access_secret, device_id, 'json-keys', remote_id, None, None

    remote_name = None
    key_name    = None
    i = 0
    while i < len(rest):
        if rest[i] == '--remote' and i + 1 < len(rest):
            remote_name = rest[i + 1]; i += 2
        elif rest[i] == '--key' and i + 1 < len(rest):
            key_name = rest[i + 1]; i += 2
        else:
            print(f'Unknown argument: {rest[i]}')
            sys.exit(1)

    return region, access_id, access_secret, device_id, 'human', None, remote_name, key_name


if __name__ == '__main__':
    _debug = '--debug' in sys.argv  # noqa: F811
    region, access_id, access_secret, device_id, mode, remote_id, remote_name, key_name = parse_args(sys.argv)
    try:
        cloud = build_cloud(region, access_id, access_secret)
        if mode == 'json-devices':
            cmd_json_devices(cloud)
        elif mode == 'json-remotes':
            cmd_json_remotes(cloud, device_id)
        elif mode == 'json-keys':
            cmd_json_keys(cloud, device_id, remote_id)
        elif key_name:
            cmd_key(cloud, device_id, key_name, remote_name)
        elif remote_name:
            cmd_remote(cloud, device_id, remote_name)
        else:
            cmd_list(cloud, device_id)
    except Exception as e:
        if mode and mode.startswith('json'):
            print(json.dumps({'ok': False, 'error': str(e)}))
        else:
            print('Error:', e)
        sys.exit(1)
