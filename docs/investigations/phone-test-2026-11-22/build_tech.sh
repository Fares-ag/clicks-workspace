#!/bin/bash
# Debug APK of the technician app for the phone, API at http://127.0.0.1:5098 (adb reverse).
set -e
W=/c/Users/TS/Downloads/clicks-workspace/.claude/worktrees/tech-fixes/clicks-technician
cd "$W"
M=android/app/src/debug/AndroidManifest.xml
cat > $M <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">
    <uses-permission android:name="android.permission.INTERNET"/>
    <!-- TEMPORARY for a phone test against a local server; reverted after the build. -->
    <application android:usesCleartextTraffic="true" tools:replace="android:usesCleartextTraffic"/>
</manifest>
XML
FB=$(python -I -c "import json;print(json.load(open('android/app/google-services.json'))['client'][0]['api_key'][0]['current_key'])")
MAPS=$(sed -n 's/^GOOGLE_MAPS_API_KEY=//p' android/local.properties | tr -d '\r')
set +e
/c/Users/TS/flutter/bin/flutter.bat build apk --debug --no-pub \
  --dart-define=API_BASE_URL=http://127.0.0.1:5098 \
  --dart-define=GOOGLE_MAPS_API_KEY=$MAPS \
  --dart-define=FIREBASE_ANDROID_API_KEY=$FB > "$1" 2>&1
rc=$?
git checkout -- $M
echo "BUILD_EXIT=$rc" >> "$1"
ls -la build/app/outputs/flutter-apk/app-debug.apk >> "$1" 2>&1
