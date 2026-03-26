#!/usr/bin/env python3
"""
ir.py — Send an IR command via the Tuya Cloud API.

USAGE
-----
  python3 ir.py send <region> <access_id> <access_secret> \
                     <device_id> <remote_id_or_name> <key_id_or_name> \
                     [api_version] [--debug]

ARGUMENTS
---------
  region            Tuya data-centre region code: eu | us | cn | in | sg
  access_id         Client ID from the Tuya IoT Platform console
  access_secret     Client Secret from the Tuya IoT Platform console
  device_id         Virtual ID of your IR blaster (found in Smart Life app →
                    device → ··· → Device Info → Virtual ID)
  remote_id_or_name Remote ID (exact) or remote name as shown in the app
                    (case-insensitive). Discover remotes with discover.py.
  key_id_or_name    Key ID (exact), key code, or key name from the app
                    (case-insensitive). Discover keys with discover.py.
  api_version       Optional. One of:
                      v1.0  — POST /v1.0/infrareds/.../command
                              body: {"key": key_code}
                      v2.0  — POST /v2.0/infrareds/.../raw/command
                              body: {"key_id": N, "category_id": N}
                      auto  — v1.0 for standard (database) keys,
                              v2.0 for learned / DIY keys  (default)
  --debug           Print detailed request/response logs to stderr.
                    Omit to run silently (only final JSON result to stdout).

OUTPUT
------
  Prints a single JSON line to stdout:
    {"ok": true}                   on success
    {"ok": false, "error": "..."}  on failure
  Exits 0 on success, 1 on failure.

TUYA API SETUP
--------------
  1. Go to https://iot.tuya.com and sign in (or create a free account).
  2. Create a Cloud project (Development → Cloud → Create Cloud Project).
     Choose your nearest region (EU / US / CN / IN / SG).
  3. In the project, open API Products and subscribe to:
       • IoT Core
       • IR Control Hub
  4. Copy the Access ID (Client ID) and Access Secret (Client Secret)
     from the project's Overview tab.
  5. In the Smart Life app, link your devices. In the Tuya console go to
     Cloud → Devices → Link Tuya App Account and follow the prompts.
  6. Find the IR blaster's Virtual ID in Smart Life:
     Tap the device → ··· (top right) → Device Info → Virtual ID.

EXAMPLES
--------
  # List all remotes and keys for a device (see discover.py)
  python3 discover.py eu MY_ID MY_SECRET DEV_ID

  # Send a key by name, auto-detect API version
  python3 ir.py send eu MY_ID MY_SECRET DEV_ID "Living Room TV" "Power" auto --debug

  # Force v1.0 command endpoint (standard/database remotes)
  python3 ir.py send eu MY_ID MY_SECRET DEV_ID "Living Room TV" "Power" v1.0

  # Force v2.0 raw command endpoint (learned / DIY remotes)
  python3 ir.py send eu MY_ID MY_SECRET DEV_ID "DIY Remote" "Button1" v2.0
"""

import sys
import json

# Set by __main__ based on --debug flag; also imported by tests.
_debug = False


def vlog(*args):
    if _debug:
        print('[ir.py]', *args, file=sys.stderr)


def make_cloud(region, access_id, access_secret):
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


def resolve_remote(cloud, device_id, remote_name_or_id):
    """Return (remote_id, category_id) for the given name or raw ID."""
    resp = cloud.cloudrequest(f'/v2.0/infrareds/{device_id}/remotes')
    if not resp or not resp.get('success'):
        vlog(f'resolve_remote failed — using raw value: {remote_name_or_id!r}')
        return remote_name_or_id, None

    remotes = resp.get('result', [])
    vlog(f'found {len(remotes)} remote(s)')
    needle = remote_name_or_id.lower()
    for r in remotes:
        rid    = r.get('remote_id', '')
        name   = r.get('remote_name', '')
        cat_id = r.get('category_id')
        if rid == remote_name_or_id or name.lower() == needle:
            vlog(f'matched remote: id={rid!r} name={name!r} category_id={cat_id}')
            return rid, cat_id

    vlog(f'no remote match for {remote_name_or_id!r} — using raw value')
    return remote_name_or_id, None


def resolve_key(cloud, device_id, remote_id, key_name_or_id):
    """Return dict {key_code, key_id, standard} for the given name or ID.

    standard=True  → database key  → send via v1.0 /command      body: {"key": key_code}
    standard=False → learned key   → send via v2.0 /raw/command   body: {"key_id": N, "category_id": N}
    """
    resp = cloud.cloudrequest(f'/v2.0/infrareds/{device_id}/remotes/{remote_id}/keys')
    if not resp or not resp.get('success'):
        vlog(f'resolve_key failed — using raw value: {key_name_or_id!r}')
        return {'key_code': key_name_or_id, 'key_id': None, 'standard': True}

    key_list = resp.get('result', {}).get('key_list', [])
    vlog(f'found {len(key_list)} key(s)')

    needle = key_name_or_id.lower()
    for k in key_list:
        key_code    = str(k.get('key', ''))
        key_id      = k.get('key_id')
        key_name    = k.get('key_name', '')
        is_standard = bool(k.get('standard_key', True))

        if (str(key_id) == key_name_or_id
                or key_code == key_name_or_id
                or key_name.lower() == needle):
            vlog(f'matched key: code={key_code!r} id={key_id} name={key_name!r} standard={is_standard}')
            return {'key_code': key_code, 'key_id': key_id, 'standard': is_standard}

    vlog(f'no key match for {key_name_or_id!r} — using raw value')
    return {'key_code': key_name_or_id, 'key_id': None, 'standard': True}


def _v1_endpoint(device_id, remote_id, key):
    url  = f'/v1.0/infrareds/{device_id}/remotes/{remote_id}/command'
    body = {'key': key['key_code']}
    return url, body


def _v2_endpoint(device_id, remote_id, key, category_id):
    url  = f'/v2.0/infrareds/{device_id}/remotes/{remote_id}/raw/command'
    kid  = key.get('key_id')
    body = {'key_id': int(kid)} if kid is not None else {'key': key['key_code']}
    if category_id is not None:
        body['category_id'] = int(category_id)
    return url, body


def send_command(region, access_id, access_secret, device_id,
                 remote_name_or_id, key_name_or_id, api_version='auto'):
    cloud = make_cloud(region, access_id, access_secret)

    remote_name_or_id = remote_name_or_id.strip('"\'')
    key_name_or_id    = key_name_or_id.strip('"\'')

    remote_id, category_id = resolve_remote(cloud, device_id, remote_name_or_id)
    key                    = resolve_key(cloud, device_id, remote_id, key_name_or_id)

    vlog(f'api_version={api_version!r} standard={key["standard"]} '
         f'key_code={key["key_code"]!r} key_id={key["key_id"]} category_id={category_id}')

    if api_version == 'v1.0':
        url, body = _v1_endpoint(device_id, remote_id, key)

    elif api_version == 'v2.0':
        url, body = _v2_endpoint(device_id, remote_id, key, category_id)

    else:
        # auto: standard (database) keys use v1.0 command endpoint;
        #       learned / DIY keys use v2.0 raw/command endpoint.
        if key['standard']:
            url, body = _v1_endpoint(device_id, remote_id, key)
        else:
            url, body = _v2_endpoint(device_id, remote_id, key, category_id)

    vlog(f'POST {url} body={json.dumps(body)}')
    result = cloud.cloudrequest(url, post=body)

    if not result or not result.get('success'):
        msg = (result.get('msg', '') or str(result.get('code', ''))) if result else 'no response'
        print(json.dumps({'ok': False, 'error': msg or 'unknown error'}))
        sys.exit(1)

    if result.get('result') is False:
        print(json.dumps({'ok': False, 'error': 'device returned result=false'}))
        sys.exit(1)

    print(json.dumps({'ok': True}))


if __name__ == '__main__':
    _args = [a for a in sys.argv if a != '--debug']
    _debug = '--debug' in sys.argv  # noqa: F811

    if len(_args) < 8 or _args[1] != 'send':
        print(__doc__)
        sys.exit(1)

    _, _, region, access_id, access_secret, device_id, remote_name_or_id, key_name_or_id = _args[:8]
    api_version = _args[8] if len(_args) > 8 else 'auto'
    send_command(region, access_id, access_secret, device_id,
                 remote_name_or_id, key_name_or_id, api_version)
