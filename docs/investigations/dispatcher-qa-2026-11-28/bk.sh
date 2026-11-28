#!/usr/bin/env bash
# bk.sh <path relative to the main folder> [...]
# Run BEFORE the first edit of a file in the dispatcher fixes. Copies the current file into
# backup-before-fixes/ (once; later calls do nothing) and records it in manifest.txt.
# A path that does not exist yet is recorded as NEW, so a restore deletes it.
ROOT="C:/Users/TS/Downloads/clicks-workspace"
B="$ROOT/docs/investigations/dispatcher-qa-2026-11-28/backup-before-fixes"
mkdir -p "$B"
for rel in "$@"; do
  rel="${rel#./}"
  if grep -qxF -e "COPY $rel" -e "NEW $rel" "$B/manifest.txt" 2>/dev/null; then continue; fi
  if [ -f "$ROOT/$rel" ]; then
    mkdir -p "$B/$(dirname "$rel")"
    cp -p "$ROOT/$rel" "$B/$rel"
    echo "COPY $rel" >> "$B/manifest.txt"
  else
    echo "NEW $rel" >> "$B/manifest.txt"
  fi
done
