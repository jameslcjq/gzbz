"""Prepare a local review candidate from a read-only live snapshot. Never deploys."""
from pathlib import Path
import hashlib
import json
import shutil
import subprocess
import sys

repo = Path(__file__).resolve().parent.parent
snapshot, output = (Path(value).resolve() for value in sys.argv[1:3])
if not output.is_relative_to(repo / 'app' / '.codex-dev') or output.exists():
    raise RuntimeError('Use a new directory inside app/.codex-dev')
inventory = json.loads((snapshot / 'files.json').read_text(encoding='utf-8-sig'))
digest = lambda file: hashlib.sha256(file.read_bytes()).hexdigest()
for file in [snapshot / 'server.js', *sorted((snapshot / 'public').glob('*'))]:
    if not file.is_file():
        raise RuntimeError('Unexpected nested live public asset')
    name = file.relative_to(snapshot).as_posix()
    if name not in inventory or digest(file) != inventory[name]['sha256']:
        raise RuntimeError('Snapshot mismatch: ' + name)

live = (snapshot / 'server.js').read_text(encoding='utf-8')
local = (repo / 'travel-web' / 'server.js').read_text(encoding='utf-8')
server = live
def replace_once(before, after):
    global server
    if server.count(before) != 1:
        raise RuntimeError('Live anchor changed: ' + before[:80])
    server = server.replace(before, after)

replace_once("    if (await hrCollaboration.handle(req, res, url)) return", "    if (await invoiceBridge.handle(req, res, url)) return\n    if (await hrCollaboration.handle(req, res, url)) return")
bridge = local[local.index('const invoiceBridge = '):local.index('const defaultAccountSetup = ')]
replace_once('const defaultAccountSetup = ', bridge + 'const defaultAccountSetup = ')
replace_once("    '.json': 'application/json; charset=utf-8',", "    '.json': 'application/json; charset=utf-8',\n    '.webmanifest': 'application/manifest+json; charset=utf-8',\n    '.svg': 'image/svg+xml',")
start = local.index("  if (['/index.html', '/hr.html', '/invoices.html'].includes(target))")
pwa = local[start:local.index('  fs.createReadStream(filePath).pipe(res)', start)]
replace_once('  fs.createReadStream(filePath).pipe(res)', pwa + '  fs.createReadStream(filePath).pipe(res)')
replace_once('const server = http.createServer((req, res) => {', "const server = http.createServer((req, res) => {\n  res.setHeader('Cache-Control', 'no-store')")

travel = output / 'travel-web'
travel.mkdir(parents=True)
shutil.copytree(snapshot / 'public', travel / 'public')
(travel / 'server.js').write_text(server, encoding='utf-8')
names = ['server.js']
for name in ['hr-collaboration.js', 'hr-worksheets.js', 'hr-people.js', 'hr-coordination.js', 'hr-statistics.js', 'hr-evidence-rules.cjs', 'hr-worksheet-rules.cjs', 'invoice-bridge.js', 'school-accounts.js', 'school-finance-codes.json']:
    shutil.copyfile(repo / 'travel-web' / name, travel / name)
    names.append(name)
for pattern in ['hr*', 'invoice*', 'pwa*']:
    for file in sorted((repo / 'travel-web' / 'public').glob(pattern)):
        shutil.copyfile(file, travel / 'public' / file.name)
        names.append('public/' + file.name)
for file in (repo / 'travel-web').glob('test-*.cjs'):
    shutil.copyfile(file, travel / file.name)
license_root = output / 'web-services' / 'license-server'
subprocess.run(['node', str(repo / 'web-services/license-server/scripts/build.cjs'), str(license_root / 'src')], check=True)
for file in (repo / 'web-services/license-server').glob('test-*.cjs'):
    shutil.copyfile(file, license_root / file.name)
shutil.copytree(repo / 'web-services/license-server/tests', license_root / 'tests')
shutil.copyfile(repo / 'web-services/test-invoice-e2e.cjs', output / 'web-services/test-invoice-e2e.cjs')

changes = []
for name in names:
    before = inventory.get(name, {}).get('sha256')
    after = digest(travel / name)
    if before != after:
        changes.append({'file': name, 'before': before, 'after': after, 'action': 'replace' if before else 'add'})
manifest = {
    'status': 'prepared-not-deployed',
    'liveServerSha256': inventory['server.js']['sha256'],
    'travelChanges': changes,
    'licenseChanges': [{'file': 'dist/' + p.name, 'after': digest(p)} for p in sorted((license_root / 'src').glob('*.js'))],
    'preservedLiveDifferences': ['schoolPublicPayload and callers', 'normalizeLine hotel_nights behavior', 'existing travel/print/public-form static assets'],
    'requiredApproval': 'Production database migration and bridge configuration; desktop release excluded'
}
(output / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps({'candidate': str(output), 'travelChanges': len(changes), 'licenseChanges': 4, 'deployed': False}))
