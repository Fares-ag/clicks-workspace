r"""Checks that the server and website code in the main folder is exactly what
was tested on 2026-11-24, before it is deployed.

    python -I docs\investigations\deploy-2026-11-24\verify_release.py           -> check
    python -I docs\investigations\deploy-2026-11-24\verify_release.py --record  -> write the manifest (done once, after the tests)

Prints OK, or the files that were added, removed or changed since. It reads
files only; it never changes anything except, with --record, the manifest.
"""
import hashlib, json, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
MANIFEST = os.path.join(HERE, 'manifest.json')
FOLDERS = ['clicks-api', 'clicks-interface', 'clicks-finance-web']
# Changes with every QA run and is not part of the service.
SKIP = {'clicks-api/scripts/qa-admin-mobile-smoke-results.json'}


def files():
    out = subprocess.run(
        ['git', '-C', ROOT, 'ls-files', '-co', '--exclude-standard', '--'] + FOLDERS,
        capture_output=True, check=True).stdout.decode('utf-8', 'replace')
    return sorted(p for p in out.split('\n') if p and p not in SKIP)


def digest(path):
    full = os.path.join(ROOT, *path.split('/'))
    if not os.path.isfile(full):
        return None
    data = open(full, 'rb').read().replace(b'\r\n', b'\n')
    return hashlib.sha256(data).hexdigest()


now = {p: digest(p) for p in files()}
now = {p: h for p, h in now.items() if h}

if '--record' in sys.argv:
    json.dump(now, open(MANIFEST, 'w', encoding='utf-8'), indent=0, sort_keys=True)
    print(f'recorded {len(now)} files')
    sys.exit(0)

want = json.load(open(MANIFEST, encoding='utf-8'))
added = sorted(set(now) - set(want))
removed = sorted(set(want) - set(now))
changed = sorted(p for p in want if p in now and want[p] != now[p])
if not (added or removed or changed):
    print(f'OK: all {len(want)} files are as tested')
    sys.exit(0)
print('STOP: the main folder is not what was tested.')
for title, rows in (('added', added), ('removed', removed), ('changed', changed)):
    for p in rows:
        print(f'  {title}: {p}')
sys.exit(2)
