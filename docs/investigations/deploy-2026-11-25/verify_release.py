"""Checks that the server code in clicks-api is exactly what was tested on
2026-11-25 before the tech API deploy.

    python -I docs\\investigations\\deploy-2026-11-25\\verify_release.py          check
    python -I docs\\investigations\\deploy-2026-11-25\\verify_release.py record   (Claude only)

Counted: every file under clicks-api except node_modules, tests, logs,
coverage and the parked railway.toml. Line endings are ignored.
"""
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..', 'clicks-api'))
MANIFEST = os.path.join(HERE, 'manifest.json')
SKIP_DIRS = {'node_modules', 'tests', 'coverage', '.git', 'loadtest'}
SKIP_FILES = {'railway.toml', 'qa-admin-mobile-smoke-results.json'}


def files():
    out = {}
    for base, dirs, names in os.walk(ROOT):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
        for n in names:
            if n in SKIP_FILES or n.endswith('.log') or n.startswith('.env'):
                continue
            p = os.path.join(base, n)
            rel = os.path.relpath(p, ROOT).replace('\\', '/')
            data = open(p, 'rb').read().replace(b'\r\n', b'\n')
            out[rel] = hashlib.sha256(data).hexdigest()
    return out


now = files()
if len(sys.argv) > 1 and sys.argv[1] == 'record':
    json.dump(now, open(MANIFEST, 'w'), indent=0, sort_keys=True)
    print('recorded', len(now), 'files')
    sys.exit(0)

was = json.load(open(MANIFEST))
added = sorted(set(now) - set(was))
removed = sorted(set(was) - set(now))
changed = sorted(k for k in set(now) & set(was) if now[k] != was[k])
if added or removed or changed:
    print('STOP: clicks-api is not what was tested.')
    for label, rows in (('added', added), ('removed', removed), ('changed', changed)):
        for r in rows:
            print('  %s: %s' % (label, r))
    sys.exit(23)
print('OK: all %d files are as tested' % len(now))
