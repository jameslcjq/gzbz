"""Prepare narrow patches against read-only production snapshots, without deploying."""
from pathlib import Path
import hashlib
import json
import shutil
import sys

root = Path(__file__).resolve().parent
snapshot, output = map(Path, sys.argv[1:3])
output.mkdir(parents=True, exist_ok=True)
local = (root / 'server.js').read_text(encoding='utf-8')
hook = local[local.index('const hrCollaboration = '):local.index('const server = http.createServer')]
server = (snapshot / 'server.js').read_text(encoding='utf-8')
anchor = "    if (req.method === 'GET' && pathname === '/api/health')"
if server.count(anchor) != 1 or server.count('const server = http.createServer') != 1 or 'const hrCollaboration' in server:
    raise RuntimeError('Unexpected live travel server; review snapshot before patching')
server = server.replace(anchor, '    if (await hrCollaboration.handle(req, res, url)) return\n' + anchor)
server = server.replace('const server = http.createServer', hook + 'const server = http.createServer')
(output / 'server.js').write_text(server, encoding='utf-8')
portal = (snapshot / 'portal.js').read_text(encoding='utf-8')
anchor = "    ['差旅登记打印', '差旅登记、查询与打印。', `${config.basePath}/sso/travel`],"
if portal.count(anchor) != 1:
    raise RuntimeError('Unexpected live portal entry')
portal = portal.replace(anchor, anchor + "\n    ['人事工资协作', '按单位填报岗位依据、财务核对和桌面采纳。', `${config.basePath}/sso/travel?target=hr`],")
start, end = portal.index("app.get('/sso/travel'"), portal.index("app.get('/sso/collect'")
route = portal[start:end]
if route.count("res.redirect('/travel/');") != 1:
    raise RuntimeError('Unexpected live SSO route')
portal = portal[:start] + route.replace("res.redirect('/travel/');", "res.redirect(req.query.target === 'hr' ? '/travel/hr.html' : '/travel/');") + portal[end:]
(output / 'portal.js').write_text(portal, encoding='utf-8')
for name in ['hr-collaboration.js', 'hr-evidence-rules.cjs', 'test-hr-collaboration.cjs']:
    shutil.copyfile(root / name, output / name)
(output / 'public').mkdir(exist_ok=True)
for name in ['hr.html', 'hr.js', 'hr.css']:
    shutil.copyfile(root / 'public' / name, output / 'public' / name)
manifest = {'before': {name: hashlib.sha256((snapshot / name).read_bytes()).hexdigest() for name in ['server.js','portal.js']},
            'files': {str(p.relative_to(output)).replace('\\','/'): hashlib.sha256(p.read_bytes()).hexdigest() for p in output.rglob('*') if p.is_file() and p.name != 'manifest.json'}}
(output / 'manifest.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
print('Prepared minimal live patches and SHA256 manifest')
