r"""Puts the main folder's server and website files back to how they were
before the release was merged in on 2026-11-24 (local files only; this is not
a production rollback).

    python -I docs\investigations\deploy-2026-11-24\restore_main_folder.py --yes

It rewrites the files listed in files-changed.txt from the local git ref
refs/backup/main-folder-before-2026-11-24 and removes the files that the
merge added.
"""
import os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
REF = 'refs/backup/main-folder-before-2026-11-24'
if '--yes' not in sys.argv:
    raise SystemExit('add --yes to restore')
rows = [l.rstrip('\n').split('\t') for l in open(os.path.join(HERE, 'files-changed.txt'), encoding='utf-8') if l.strip()]
for status, path in rows:
    full = os.path.join(ROOT, *path.split('/'))
    if status == 'A':
        if os.path.exists(full):
            os.remove(full)
        continue
    old = subprocess.run(['git', '-C', ROOT, 'show', f'{REF}:{path}'], capture_output=True, check=True).stdout
    cur = open(full, 'rb').read() if os.path.exists(full) else b''
    old = old.replace(b'\r\n', b'\n')
    if b'\r\n' in cur:
        old = old.replace(b'\n', b'\r\n')
    open(full, 'wb').write(old)
print('restored', len(rows), 'files')
