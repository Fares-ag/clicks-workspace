#!/bin/bash
# build_user.sh <clicks-user dir> <log> [port]  -> debug APK for the phone, API http://127.0.0.1:<port>,
# re-signed with the store upload key so it installs over the copy on the phone (data kept).
W="$1"; LOG="$2"; PORT="${3:-5098}"
cd "$W" || exit 1
M=android/app/src/debug/AndroidManifest.xml
cp $M "$LOG.manifest.bak"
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
/c/Users/TS/flutter/bin/flutter.bat build apk --debug --no-pub --target-platform android-arm64 \
  --dart-define=API_BASE_URL=http://127.0.0.1:$PORT \
  --dart-define=GOOGLE_MAPS_API_KEY=$MAPS \
  --dart-define=FIREBASE_ANDROID_API_KEY=$FB > "$LOG" 2>&1
rc=$?
cp "$LOG.manifest.bak" $M; git checkout -- $M 2>/dev/null
echo "BUILD_EXIT=$rc" >> "$LOG"
[ $rc -eq 0 ] || exit $rc
KP=/c/Users/TS/Downloads/clicks-workspace/clicks-user/android/key.properties
export KSP=$(sed -n 's/^storePassword=//p' $KP | tr -d '\r'); export KYP=$(sed -n 's/^keyPassword=//p' $KP | tr -d '\r')
BT=/c/Users/TS/AppData/Local/Android/Sdk/build-tools/36.0.0
OUT="$W/build/app/outputs/flutter-apk/app-debug-uploadkey.apk"
"$BT/apksigner.bat" sign --ks /c/Users/TS/Downloads/clicks-workspace/clicks-user/android/clicks-release.jks --ks-key-alias clicks-release \
  --ks-pass env:KSP --key-pass env:KYP --out "$OUT" "$W/build/app/outputs/flutter-apk/app-debug.apk" >> "$LOG" 2>&1
echo "SIGN_EXIT=$?" >> "$LOG"; ls -la "$OUT" >> "$LOG"
