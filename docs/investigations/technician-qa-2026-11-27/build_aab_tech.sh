#!/bin/bash
# build_aab_tech.sh <log>
# The Google Play bundle (.aab) of the technician app from the technician-markets
# worktree, built with the project's own scripts/build-aab-production.ps1 and
# signed with the upload key. Lends the worktree the signing settings and the
# Maps and Sentry values from the main folder and takes them back afterwards.
# No secret value is printed.
LOG="$1"
W=/c/Users/TS/Downloads/clicks-workspace/.claude/worktrees/technician-markets/clicks-technician
M=/c/Users/TS/Downloads/clicks-workspace/clicks-technician
U=/c/Users/TS/Downloads/clicks-workspace/clicks-user
P="$(cd "$(dirname "$0")" && pwd)"
cd "$W" || exit 1

cp "$W/android/local.properties" "$P/tech-aab-local.properties.bak" || exit 1
cleanup() {
  cp "$P/tech-aab-local.properties.bak" "$W/android/local.properties"
  rm -f "$W/android/key.properties"
}
trap cleanup EXIT

# The technician keystore is the same file as the customer app's; the main
# folder's technician key.properties is blank, so the settings come from the
# customer app's, pointing at the technician keystore.
grep -v "^storeFile=" "$U/android/key.properties" | tr -d '\r' > "$W/android/key.properties"
echo "storeFile=C:/Users/TS/Downloads/clicks-workspace/clicks-technician/android/clicks-release.jks" >> "$W/android/key.properties"

MAPS=$(sed -n 's/^GOOGLE_MAPS_API_KEY=//p' "$M/android/local.properties" | tr -d '\r')
DSN=$(sed -n 's/^SENTRY_DSN=//p' "$M/android/local.properties" | tr -d '\r')
[ -n "$MAPS" ] && [ -n "$DSN" ] || { echo "a build value is missing" > "$LOG"; exit 1; }
grep -q "^GOOGLE_MAPS_API_KEY=" "$W/android/local.properties" || { printf '\n'; echo "GOOGLE_MAPS_API_KEY=$MAPS"; } >> "$W/android/local.properties"
grep -q "^SENTRY_DSN=" "$W/android/local.properties" || echo "SENTRY_DSN=$DSN" >> "$W/android/local.properties"

export GRADLE_OPTS="-Dorg.gradle.jvmargs=-Xmx3g -XX:MaxMetaspaceSize=1g -XX:ReservedCodeCacheSize=256m"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$(cygpath -w "$W/scripts/build-aab-production.ps1")" > "$LOG" 2>&1
rc=$?
echo "BUILD_EXIT=$rc" >> "$LOG"
ls -la build/app/outputs/bundle/release/app-release.aab >> "$LOG" 2>&1
exit $rc
