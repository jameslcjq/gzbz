"""Apply the reviewed HTML-only shared theme, with Nginx validation and rollback."""
from pathlib import Path
from datetime import datetime, timezone
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time

source = Path(sys.argv[1]).resolve()
if not str(source).startswith('/opt/deploy-backups/web-theme-'):
    raise RuntimeError('Invalid source directory')
backup = source / 'before'
if backup.exists():
    raise RuntimeError('Prior deployment exists; inspect its result')

def transform(text, tls_only=True):
    blocks = []
    cursor = 0
    for match in re.finditer(r'(?m)^server\s*\{', text):
        if match.start() < cursor:
            continue
        depth, end = 0, match.start()
        for i in range(text.index('{', match.start()), len(text)):
            if text[i] == '{': depth += 1
            elif text[i] == '}':
                depth -= 1
                if depth == 0:
                    end = i + 1
                    break
        block = text[match.start():end]
        if not tls_only or re.search(r'listen\s+(?:\[::\]:)?443\b', block):
            if 'laojiu-theme.conf' not in block:
                pos = block.index('{') + 1
                block = block[:pos] + '\n    include /etc/nginx/snippets/laojiu-theme.conf;' + block[pos:]
            # Headers declared in a location replace inheritance from its parent.
            lines = block.splitlines(keepends=True)
            for index in range(len(lines)-1, -1, -1):
                if 'proxy_pass ' not in lines[index]: continue
                start = index
                while start > 0 and 'location ' not in lines[start]: start -= 1
                stop = index
                while stop < len(lines)-1 and '}' not in lines[stop]: stop += 1
                if not any('proxy_set_header Accept-Encoding' in line for line in lines[start:stop+1]):
                    lines.insert(index+1, '        proxy_set_header Accept-Encoding "";\n')
            block = ''.join(lines)
        blocks.extend([text[cursor:match.start()], block])
        cursor = end
    blocks.append(text[cursor:])
    return ''.join(blocks)

configs = {
    Path('/etc/nginx/conf.d/bureau.conf'): True,
    Path('/etc/nginx/conf.d/download.conf'): False,
    Path('/etc/nginx/conf.d/derp.conf'): True,
    Path('/etc/nginx/sites-available/default'): False,
}
changes = {}
for file, tls in configs.items():
    original = file.read_text()
    result = transform(original, tls)
    if file.name == 'bureau.conf':
        marker = 'location ^~ /collect/ {'
        begin = result.index(marker)
        end = result.index('\n    }', begin)
        section = result[begin:end]
        old = 'proxy_redirect ~^(/.*)$ /collect$1;'
        new = 'proxy_redirect ~^/(?!collect(?:/|$))(.*)$ /collect/$1;'
        if section.count(old) != 1 and section.count(new) != 1:
            raise RuntimeError('Collection redirect anchor changed')
        section = section.replace(old, new)
        result = result[:begin] + section + result[end:]
    changes[file] = result.encode()
changes[Path('/etc/nginx/snippets/laojiu-theme.conf')] = (source / 'nginx-theme.conf').read_bytes()
changes[Path('/var/www/laojiu-shared-ui/unified.css')] = (source / 'unified.css').read_bytes()

backup.mkdir(mode=0o700)
prior = {}
for file in changes:
    if file.exists():
        dest = backup / str(file).lstrip('/')
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(file, dest)
        prior[str(file)] = hashlib.sha256(file.read_bytes()).hexdigest()
    else:
        prior[str(file)] = None
(backup / 'manifest.json').write_text(json.dumps(prior, indent=2))

def atomic(file, data):
    file.parent.mkdir(parents=True, exist_ok=True)
    temporary = file.with_name(file.name + '.theme-tmp')
    temporary.write_bytes(data)
    os.chmod(temporary, 0o644)
    os.replace(temporary, file)

applied = []
try:
    for file, data in changes.items():
        atomic(file, data)
        applied.append(file)
    subprocess.run(['nginx', '-t'], check=True)
    subprocess.run(['systemctl', 'reload', 'nginx'], check=True)
    urls = ['https://jyj.yunbg.vip/admin-portal/', 'https://jyj.yunbg.vip/travel/hr.html',
            'https://jyj.yunbg.vip/collect/', 'https://jyj.yunbg.vip/api/license/admin/center',
            'https://jyj.yunbg.vip/downloads/', 'https://derp.yunbg.vip/']
    for url in urls:
        # reload returns before the replacement workers necessarily accept traffic.
        for attempt in range(8):
            response = subprocess.run(['curl','-fsSL','--max-time','10',url],capture_output=True)
            page = response.stdout
            if response.returncode == 0 and b'/shared-ui/unified.css?v=20261113-3' in page:
                break
            time.sleep(.5)
        else:
            raise RuntimeError('Theme link not delivered after reload: ' + url)
        if '/collect/' in url and '登录'.encode() not in page:
            raise RuntimeError('Collection redirect failed')
    result = {'status':'deployed','backup':str(backup),'checked':urls,'files':{str(f):hashlib.sha256(f.read_bytes()).hexdigest() for f in changes}}
    (source / 'result.json').write_text(json.dumps(result,indent=2))
    print(json.dumps({'status':'deployed','checked':len(urls),'backup':str(backup)}))
except Exception:
    for file in applied:
        if prior[str(file)] is not None:
            atomic(file, (backup / str(file).lstrip('/')).read_bytes())
        elif file.exists():
            dest = backup / 'rolled-back-new-files' / str(file).lstrip('/')
            dest.parent.mkdir(parents=True,exist_ok=True)
            file.rename(dest)
    subprocess.run(['nginx','-t'],check=True)
    subprocess.run(['systemctl','reload','nginx'],check=True)
    raise
