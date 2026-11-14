"""Run on the approved VPS with a reviewed staging directory and manifest."""
from pathlib import Path
import datetime
import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import urllib.request
import urllib.error

stage = Path(sys.argv[1]).resolve()
if not str(stage).startswith('/opt/deploy-backups/hr-collaboration-') or stage.name != 'staged':
    raise RuntimeError('Unexpected staging path')
backup = stage.parent / 'before'
if backup.exists():
    raise RuntimeError('Backup already exists; do not repeat deployment blindly')
manifest = json.loads((stage / 'manifest.json').read_text())
travel = Path('/opt/travel-web')
portal = Path('/opt/jyj-admin-portal/server.js')
targets = {'server.js': travel / 'server.js', 'portal.js': portal,
           'hr-collaboration.js': travel / 'hr-collaboration.js', 'hr-evidence-rules.cjs': travel / 'hr-evidence-rules.cjs',
           **{f'public/{name}': travel / 'public' / name for name in ['hr.html', 'hr.js', 'hr.css']}}
def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

for name in targets:
    if digest(stage / name) != manifest['files'][name]:
        raise RuntimeError('Staged hash mismatch: ' + name)
for name in ['server.js', 'portal.js']:
    if digest(targets[name]) != manifest['before'][name]:
        raise RuntimeError('Live source changed; take a new snapshot: ' + name)
for name, target in targets.items():
    if name not in ['server.js', 'portal.js'] and target.exists():
        raise RuntimeError('Unexpected existing collaboration file: ' + str(target))
for name in ['server.js', 'portal.js', 'hr-collaboration.js', 'hr-evidence-rules.cjs', 'public/hr.js']:
    subprocess.run(['node', '--check', str(stage / name)], check=True)
env = {**os.environ, 'NODE_PATH': str(travel / 'node_modules'), 'HR_TEST_SERVER': str(stage / 'server.js')}
env.pop('HR_VISUAL_SCRIPT', None)
subprocess.run(['node', str(stage / 'test-hr-collaboration.cjs')], env=env, check=True, timeout=60)

backup.mkdir(mode=0o700)
for name in ['server.js', 'portal.js']:
    if digest(targets[name]) != manifest['before'][name]:
        raise RuntimeError('Live source changed during validation')
    shutil.copy2(targets[name], backup / name)
for source, name in [(travel / 'data/travel.sqlite', 'travel.sqlite'), (travel / 'data/hr-collaboration.sqlite', 'hr-collaboration.sqlite')]:
    if source.exists():
        with sqlite3.connect(f'file:{source}?mode=ro', uri=True) as src, sqlite3.connect(backup / name) as dest:
            src.backup(dest)
        os.chmod(backup / name, 0o600)
installed = []
def atomic_copy(source, target, owner):
    temp = target.with_name(target.name + '.hr-deploy-tmp')
    shutil.copyfile(source, temp)
    os.chmod(temp, owner.st_mode & 0o777)
    os.chown(temp, owner.st_uid, owner.st_gid)
    os.replace(temp, target)

travel_owner = targets['server.js'].stat()
portal_owner = portal.stat()
try:
    subprocess.run(['systemctl', 'stop', 'travel-web', 'jyj-admin-portal'], check=True)
    for name, target in targets.items():
        atomic_copy(stage / name, target, portal_owner if name == 'portal.js' else travel_owner)
        installed.append(name)
    subprocess.run(['systemctl', 'start', 'travel-web', 'jyj-admin-portal'], check=True)
    import time
    healthy = False
    for attempt in range(30):
        try:
            with urllib.request.urlopen('http://127.0.0.1:8788/api/health', timeout=2) as response:
                healthy = json.load(response)['data']['ok'] is True
            if healthy:
                break
        except (OSError, ValueError, KeyError):
            pass
        time.sleep(0.3)
    if not healthy:
        raise RuntimeError('Travel health check failed')
    try:
        urllib.request.urlopen('http://127.0.0.1:8788/api/hr/context', timeout=3)
        raise RuntimeError('Anonymous collaboration request unexpectedly accepted')
    except urllib.error.HTTPError as error:
        if error.code != 401:
            raise
    for name, target in targets.items():
        if digest(target) != manifest['files'][name]:
            raise RuntimeError('Installed hash mismatch')
    subprocess.run(['systemctl', 'is-active', 'travel-web', 'jyj-admin-portal'], check=True)
    outcome = {'status': 'deployed', 'at': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'backup': str(backup), 'sha256': {name: digest(target) for name, target in targets.items()}}
    (stage.parent / 'result.json').write_text(json.dumps(outcome, indent=2))
    print(json.dumps({'status': outcome['status'], 'backup': str(backup)}))
except Exception:
    subprocess.run(['systemctl', 'stop', 'travel-web', 'jyj-admin-portal'], check=False)
    for name in installed:
        target = targets[name]
        if name in ['server.js', 'portal.js']:
            atomic_copy(backup / name, target, portal_owner if name == 'portal.js' else travel_owner)
        else:
            destination = backup / 'rolled-back-new-files' / name
            destination.parent.mkdir(parents=True, exist_ok=True)
            target.rename(destination)
    subprocess.run(['systemctl', 'start', 'travel-web', 'jyj-admin-portal'], check=False)
    raise
