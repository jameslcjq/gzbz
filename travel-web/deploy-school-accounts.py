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
if not str(stage).startswith('/opt/deploy-backups/school-accounts-') or stage.name != 'staged':
    raise RuntimeError('Invalid staging directory')
backup = stage.parent / 'before'
if backup.exists():
    raise RuntimeError('Backup already exists; inspect previous attempt')
root = Path('/opt/travel-web')
manifest = json.loads((stage / 'manifest.json').read_text())
names = ['server.js','hr-collaboration.js','school-accounts.js','school-finance-codes.json','public/hr.html','public/hr.js','public/hr.css']
def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()
for name, expected in manifest['files'].items():
    if digest(stage / name) != expected:
        raise RuntimeError('Staging hash mismatch: ' + name)
for name, expected in manifest['before'].items():
    if digest(root / name) != expected:
        raise RuntimeError('Live source changed: ' + name)
for name in ['school-accounts.js','school-finance-codes.json']:
    if (root / name).exists():
        raise RuntimeError('Unexpected account file already deployed')
for name in ['server.js','hr-collaboration.js','school-accounts.js','public/hr.js']:
    subprocess.run(['node','--check',str(stage / name)],check=True)
env = {**os.environ,'NODE_PATH':str(root / 'node_modules'),'HR_TEST_SERVER':str(stage / 'server.js')}
env.pop('SCHOOL_VISUAL_SCRIPT',None)
env.pop('HR_VISUAL_SCRIPT',None)
for name in ['test-school-accounts.cjs','test-hr-collaboration.cjs']:
    subprocess.run(['node',str(stage / name)],env=env,check=True,timeout=90)

owner = (root / 'server.js').stat()
backup.mkdir(mode=0o700)
for name in manifest['before']:
    if digest(root / name) != manifest['before'][name]:
        raise RuntimeError('Source changed during validation')
    target = backup / name
    target.parent.mkdir(parents=True,exist_ok=True)
    shutil.copy2(root / name,target)
def copy_atomic(source,target):
    temporary = target.with_name(target.name+'.accounts-tmp')
    shutil.copyfile(source,temporary)
    os.chmod(temporary,owner.st_mode & 0o777)
    os.chown(temporary,owner.st_uid,owner.st_gid)
    os.replace(temporary,target)

installed = []
before_users = None
try:
    subprocess.run(['systemctl','stop','travel-web'],check=True)
    for name in ['travel.sqlite','hr-collaboration.sqlite']:
        with sqlite3.connect(f'file:{root}/data/{name}?mode=ro',uri=True) as src, sqlite3.connect(backup / name) as dest:
            src.backup(dest)
            if dest.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
                raise RuntimeError('Backup integrity failed')
        os.chmod(backup / name,0o600)
    with sqlite3.connect(backup / 'travel.sqlite') as db:
        before_users = db.execute('SELECT id,username,password_hash,role,disabled FROM users ORDER BY id').fetchall()
    for name in names:
        copy_atomic(stage / name,root / name)
        installed.append(name)
    subprocess.run(['systemctl','start','travel-web'],check=True)
    healthy = False
    for _ in range(50):
        try:
            with urllib.request.urlopen('http://127.0.0.1:8788/api/health',timeout=2) as r:
                healthy = json.load(r)['data']['ok'] is True
            if healthy:
                break
        except (OSError,KeyError,ValueError):
            pass
        time.sleep(0.3)
    if not healthy:
        raise RuntimeError('Health check failed')
    with sqlite3.connect(f'file:{root}/data/travel.sqlite?mode=ro',uri=True) as db:
        for row in before_users:
            if tuple(db.execute('SELECT id,username,password_hash,role,disabled FROM users WHERE id=?',(row[0],)).fetchone()) != tuple(row):
                raise RuntimeError('Pre-existing account changed unexpectedly')
        db.row_factory = sqlite3.Row
        missing = db.execute('SELECT s.id FROM schools s LEFT JOIN school_default_accounts a ON a.school_id=s.id WHERE s.enabled=1 GROUP BY s.id HAVING COUNT(a.user_id)<>3').fetchall()
        if missing:
            raise RuntimeError('Some enabled schools lack three verified account mappings')
        accounts = [dict(row) for row in db.execute('SELECT s.school_name,a.school_id,a.fiscal_code,a.account_role,u.id AS user_id,u.username,u.must_change_password,u.disabled FROM school_default_accounts a JOIN schools s ON s.id=a.school_id JOIN users u ON u.id=a.user_id ORDER BY a.fiscal_code,a.account_role')]
        new_count = db.execute('SELECT COUNT(*) FROM users').fetchone()[0]-len(before_users)
    for name in names:
        if digest(root / name) != manifest['files'][name]:
            raise RuntimeError('Installed hash mismatch')
    subprocess.run(['systemctl','is-active','travel-web','jyj-admin-portal'],check=True)
    result = {'status':'deployed','existingAccountsPreserved':True,'createdAccounts':new_count,'backup':str(backup),'accounts':accounts,'sha256':{name:digest(root / name) for name in names}}
    (stage.parent / 'result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
    print(json.dumps({'status':'deployed','createdAccounts':new_count,'schoolCount':len({a['school_id'] for a in accounts}),'existingAccountsPreserved':True,'backup':str(backup)}))
except Exception:
    subprocess.run(['systemctl','stop','travel-web'],check=False)
    # 旧代码不认识强制改密标记。回退前停用本次新增账号，不能留下可用初始密码。
    if before_users is not None:
        with sqlite3.connect(root / 'data/travel.sqlite') as db:
            old_ids = {row[0] for row in before_users}
            for (user_id,) in db.execute('SELECT id FROM users').fetchall():
                if user_id not in old_ids:
                    db.execute('UPDATE users SET disabled=1 WHERE id=?',(user_id,))
                    db.execute('DELETE FROM sessions WHERE user_id=?',(user_id,))
    for name in installed:
        if name in manifest['before']:
            copy_atomic(backup / name,root / name)
        else:
            target=backup / 'rolled-back-new-files' / name
            target.parent.mkdir(parents=True,exist_ok=True)
            (root / name).rename(target)
    subprocess.run(['systemctl','start','travel-web'],check=False)
    raise
