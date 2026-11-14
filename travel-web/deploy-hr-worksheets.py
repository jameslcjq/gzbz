from pathlib import Path
import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import time
import urllib.request

stage = Path(sys.argv[1]).resolve()
if stage.name != 'staged' or not str(stage.parent).startswith('/opt/deploy-backups/hr-seven-'):
    raise RuntimeError('Invalid stage')
root = Path('/opt/travel-web')
backup = stage.parent / 'before'
if backup.exists():
    raise RuntimeError('Backup already exists; inspect prior execution')
manifest = json.loads((stage / 'manifest.json').read_text())
names = manifest['install']
digest = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
for name, expected in manifest['files'].items():
    if digest(stage / name) != expected:
        raise RuntimeError('Candidate hash mismatch: ' + name)
for name, expected in manifest['before'].items():
    if digest(root / name) != expected:
        raise RuntimeError('Live file changed: ' + name)
for name in names:
    if name not in manifest['before'] and (root / name).exists():
        raise RuntimeError('Unexpected new file exists: ' + name)
for name in names:
    if name.endswith(('.js', '.cjs')):
        subprocess.run(['node', '--check', str(stage / name)], check=True)
env = {**os.environ, 'NODE_PATH': str(root / 'node_modules'), 'HR_TEST_SERVER': str(stage / 'server.js')}
env.pop('SCHOOL_VISUAL_SCRIPT', None)
env.pop('HR_VISUAL_SCRIPT', None)
for test in ['test-hr-worksheets.cjs', 'test-hr-collaboration.cjs', 'test-school-accounts.cjs']:
    subprocess.run(['node', str(stage / test)], env=env, check=True, timeout=90)
backup.mkdir(mode=0o700)
for name, expected in manifest['before'].items():
    if digest(root / name) != expected:
        raise RuntimeError('Live file changed during tests')
    dest = backup / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(root / name, dest)
owner = (root / 'server.js').stat()
def install(source, target):
    temp = target.with_name(target.name + '.hr-seven-tmp')
    shutil.copyfile(source, temp)
    os.chown(temp, owner.st_uid, owner.st_gid)
    os.chmod(temp, owner.st_mode & 0o777)
    os.replace(temp, target)

installed = []
try:
    subprocess.run(['systemctl', 'stop', 'travel-web'], check=True)
    for name in ['travel.sqlite', 'hr-collaboration.sqlite']:
        with sqlite3.connect(f'file:{root}/data/{name}?mode=ro', uri=True) as src, sqlite3.connect(backup / name) as dst:
            src.backup(dst)
            if dst.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
                raise RuntimeError('Backup integrity failed')
        os.chmod(backup / name, 0o600)
    for name in names:
        install(stage / name, root / name)
        installed.append(name)
    subprocess.run(['systemctl', 'start', 'travel-web'], check=True)
    healthy = False
    for _ in range(50):
        try:
            with urllib.request.urlopen('http://127.0.0.1:8788/api/health', timeout=2) as r:
                healthy = json.load(r)['data']['ok'] is True
            if healthy:
                break
        except (OSError, ValueError, KeyError):
            pass
        time.sleep(.3)
    if not healthy:
        raise RuntimeError('Health failed')
    with sqlite3.connect(f'file:{root}/data/hr-collaboration.sqlite?mode=ro', uri=True) as db:
        count = db.execute('SELECT COUNT(*) FROM hr_worksheet_rows').fetchone()[0]
        if count != 0:
            raise RuntimeError('Unexpected initial production personnel rows')
    for name in names:
        if digest(root / name) != manifest['files'][name]:
            raise RuntimeError('Installed hash mismatch')
    subprocess.run(['systemctl', 'is-active', 'travel-web', 'jyj-admin-portal'], check=True)
    result = {'status': 'deployed', 'personnelRows': count, 'backup': str(backup), 'sha256': {n:digest(root / n) for n in names}}
    (stage.parent / 'result.json').write_text(json.dumps(result, indent=2))
    print(json.dumps(result))
except Exception:
    subprocess.run(['systemctl', 'stop', 'travel-web'], check=False)
    for name in installed:
        if name in manifest['before']:
            install(backup / name, root / name)
        else:
            target = backup / 'rolled-back-new-files' / name
            target.parent.mkdir(parents=True, exist_ok=True)
            (root / name).rename(target)
    subprocess.run(['systemctl', 'start', 'travel-web'], check=False)
    raise
