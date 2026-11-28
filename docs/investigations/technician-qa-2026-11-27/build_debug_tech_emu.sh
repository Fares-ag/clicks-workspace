#!/bin/bash
# build_debug_tech_emu.sh <log>
# Debug APK of the technician app (worktree technician-markets) for the
# emulator, API at http://10.0.2.2:5098 (the local QA server on this PC).
# Lends the Maps key and a cleartext override, and takes both back.
LOG="$1"
W=/c/Users/TS/Downloads/clicks-workspace/.claude/worktrees/technician-markets/clicks-technician
M=/c/Users/TS/Downloads/clicks-workspace/clicks-technician
P="$(cd "$(dirname "$0")" && pwd)"
cd "$W" || exit 1
MAN=android/app/src/debug/AndroidManifest.xml

cp "$W/android/local.properties" "$P/tech-emu-local.properties.bak" || exit 1
cleanup() {
  cp "$P/tech-emu-local.properties.bak" "$W/android/local.properties"
  git checkout -- "$MAN"
}
trap cleanup EXIT

cat > "$MAN" <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">
    <uses-permission android:name="android.permission.INTERNET"/>
    <!-- TEMPORARY for an emulator run against a local server; reverted after the build. -->
    <application android:usesCleartextTraffic="true" tools:replace="android:usesCleartextTraffic"/>
</manifest>
XML

FB=$(python -I -c "import json;print(json.load(open('android/app/google-services.json'))['client'][0]['api_key'][0]['current_key'])")
MAPS=$(sed -n 's/^GOOGLE_MAPS_API_KEY=//p' "$M/android/local.properties" | tr -d '\r')
[ -n "$FB" ] && [ -n "$MAPS" ] || { echo "a build value is missing" > "$LOG"; exit 1; }
if ! grep -q "^GOOGLE_MAPS_API_KEY=" "$W/android/local.properties"; then
  { printf '\n'; echo "GOOGLE_MAPS_API_KEY=$MAPS"; } >> "$W/android/local.properties"
fi

export GOOGLE_MAPS_API_KEY="$MAPS"
export GRADLE_OPTS="-Dorg.gradle.jvmargs=-Xmx3g -XX:MaxMetaspaceSize=1g -XX:ReservedCodeCacheSize=256m"
/c/Users/TS/flutter/bin/flutter.bat build apk --debug --no-pub --target-platform android-x64 \
  --dart-define=API_BASE_URL=http://10.0.2.2:5098 \
  --dart-define=GOOGLE_MAPS_API_KEY=$MAPS \
  --dart-define=FIREBASE_ANDROID_API_KEY=$FB > "$LOG" 2>&1
rc=$?
echo "BUILD_EXIT=$rc" >> "$LOG"
ls -la build/app/outputs/flutter-apk/app-debug.apk >> "$LOG" 2>&1
exit $rc
