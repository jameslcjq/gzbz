"""Restore the verified pre-theme family proxy configuration only."""
from pathlib import Path
import subprocess
import time

target = Path('/etc/nginx/conf.d/family-archive.conf')
original = Path('/opt/deploy-backups/web-theme-20261113-1832/before/etc/nginx/conf.d/family-archive.conf').read_bytes()
current = target.read_bytes()
expected = current.replace(b'    include /etc/nginx/snippets/laojiu-theme.conf;\n', b'').replace(b'        proxy_set_header Accept-Encoding "";\n', b'')
if expected != original:
    raise RuntimeError('Unexpected family configuration changes; do not overwrite')
backup = Path('/opt/deploy-backups/family-original-theme-20261113')
backup.mkdir(mode=0o700)
(backup / 'family-archive.conf').write_bytes(current)
try:
    target.write_bytes(original)
    subprocess.run(['nginx', '-t'], check=True)
    subprocess.run(['systemctl', 'reload', 'nginx'], check=True)
    for attempt in range(10):
        page = subprocess.check_output(['curl', '-fsS', '--max-time', '10', 'https://img.yunbg.vip/'])
        if b'/shared-ui/unified.css' not in page and b'<html' in page:
            break
        time.sleep(.5)
    else:
        raise RuntimeError('Original theme not observed')
    print('RESTORED: exact original configuration; no shared stylesheet; original application files untouched')
except Exception:
    target.write_bytes(current)
    subprocess.run(['nginx', '-t'], check=True)
    subprocess.run(['systemctl', 'reload', 'nginx'], check=True)
    raise
