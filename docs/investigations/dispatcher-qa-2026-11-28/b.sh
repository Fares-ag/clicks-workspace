#!/usr/bin/env bash
# b.sh <who> <file.js | ->   send a snippet (with prelude.js in front) to the browser controller as <who>
D="C:/Users/TS/Downloads/clicks-workspace/docs/investigations/dispatcher-qa-2026-11-28"
who="${1:-disp1}"; src="${2:--}"
tmp="$D/.snippet-$who.js"
cat "$D/prelude.js" > "$tmp"
if [ "$src" = "-" ]; then cat >> "$tmp"; else cat "$src" >> "$tmp"; fi
curl -s -X POST --data-binary @"$tmp" "http://127.0.0.1:5193/run?p=$who&timeout=${T:-90000}"
echo
if [ -z "$NOISSUES" ]; then curl -s "http://127.0.0.1:5193/issues?p=$who" | grep -v "Future Flag\|v7_\|reactrouter" ; fi
