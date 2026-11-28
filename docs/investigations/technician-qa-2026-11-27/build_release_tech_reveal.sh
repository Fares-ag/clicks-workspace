#!/bin/bash
# build_release_tech_reveal.sh <log>
# A production RELEASE build of the technician app from the technician-markets
# worktree (branch feat/technician-job-reveal), arm64 only, for the owner's own
# phone. Lends the worktree the signing settings and the Maps and Sentry values
# from the main folder and takes them back afterwards. No secret is printed.
LOG="$1"
W=/c/Users/TS/Downloads/clicks-workspace/.claude/worktrees/technician-markets/clicks-technician
M=/c/Users/TS/Downloads/clicks-workspace/clicks-technician
U=/c/Users/TS/Downloads/clicks-workspace/clicks-user
P="$(cd "$(dirname "$0")" && pwd)"
cd "$W" || exit 1

cp "$W/android/local.properties" "$P/tech-reveal-local.properties.bak" || exit 1

cleanup() {
  cp "$P/tech-reveal-local.properties.bak" "$W/android/local.properties"
  rm -f "$W/android/key.properties"
}
trap cleanup EXIT

# Signing: the technician keystore is the same file as the customer app's; the
# main folder's technician key.properties is blank, so the settings come from
# the customer app's, with the technician keystore's full path.
grep -v "^storeFile=" "$U/android/key.properties" | tr -d '\r' > "$W/android/key.properties"
echo "storeFile=C:/Users/TS/Downloads/clicks-workspace/clicks-technician/android/clicks-release.jks" >> "$W/android/key.properties"

FB=$(python -I -c "import json;print(json.load(open('android/app/google-services.json'))['client'][0]['api_key'][0]['current_key'])")
MAPS=$(sed -n 's/^GOOGLE_MAPS_API_KEY=//p' "$M/android/local.properties" | tr -d '\r')
DSN=$(sed -n 's/^SENTRY_DSN=//p' "$M/android/local.properties" | tr -d '\r')
[ -n "$FB" ] && [ -n "$MAPS" ] && [ -n "$DSN" ] || { echo "a build value is missing" > "$LOG"; exit 1; }
if ! grep -q "^GOOGLE_MAPS_API_KEY=" "$W/android/local.properties"; then
  { printf '\n'; echo "GOOGLE_MAPS_API_KEY=$MAPS"; } >> "$W/android/local.properties"
fi

export GOOGLE_MAPS_API_KEY="$MAPS"
export GRADLE_OPTS="-Dorg.gradle.jvmargs=-Xmx3g -XX:MaxMetaspaceSize=1g -XX:ReservedCodeCacheSize=256m"
/c/Users/TS/flutter/bin/flutter.bat build apk --release --no-pub --target-platform android-arm64 \
  --dart-define=ENV=production \
  --dart-define=GOOGLE_MAPS_API_KEY=$MAPS \
  --dart-define=FIREBASE_ANDROID_API_KEY=$FB \
  --dart-define=SENTRY_DSN=$DSN > "$LOG" 2>&1
rc=$?
echo "BUILD_EXIT=$rc" >> "$LOG"
ls -la build/app/outputs/flutter-apk/app-release.apk >> "$LOG" 2>&1
exit $rc
