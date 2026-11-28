#!/usr/bin/env bash
# Puts every file the dispatcher fixes touched back as it was before (copies) and removes files
# the fixes added (NEW). Dry run unless called with --go.
ROOT="C:/Users/TS/Downloads/clicks-workspace"
B="$ROOT/docs/investigations/dispatcher-qa-2026-11-28/backup-before-fixes"
while read -r kind rel; do
  [ -z "$rel" ] && continue
  if [ "$kind" = "COPY" ]; then
    echo "restore $rel"; [ "$1" = "--go" ] && cp -p "$B/$rel" "$ROOT/$rel"
  elif [ "$kind" = "NEW" ]; then
    echo "remove  $rel"; [ "$1" = "--go" ] && rm -f "$ROOT/$rel"
  fi
done < "$B/manifest.txt"
