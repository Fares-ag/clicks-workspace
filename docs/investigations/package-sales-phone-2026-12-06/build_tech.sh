#!/bin/bash
# Debug APK of the technician app (package sales branch) for the phone, API at
# http://127.0.0.1:5098 through adb reverse, then re-signed with the upload key
# (clicks-release.jks) so it installs over the phone's app without wiping it.
# Passwords are read from clicks-user/android/key.properties and never printed.
#   build_tech.sh <log file>
set -e
W=/c/Users/TS/Downloads/clicks-workspace/.claude/worktrees/tech-release-129/clicks-technician
D=/c/Users/TS/Downloads/clicks-workspace/docs/investigations/package-sales-phone-2026-12-06
cd "$W"
M=android/app/src/debug/AndroidManifest.xml
cp $M "$D/debug-manifest.bak"
cat > $M <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">
    <uses-permission android:name="android.permission.INTERNET"/>
    <!-- TEMPORARY for a phone test against a local server; reverted after the build. -->
    <application android:usesCleartextTraffic="true" tools:replace="android:usesCleartextTraffic"/>
</manifest>
XML
FB=$(python -I -c "import json;print(json.load(open('android/app/google-services.json'))['client'][0]['api_key'][0]['current_key'])")
MAPS=$(sed -n 's/^GOOGLE_MAPS_API_KEY=//p' /c/Users/TS/Downloads/clicks-workspace/clicks-technician/android/local.properties | tr -d '\r')
set +e
/c/Users/TS/flutter/bin/flutter.bat build apk --debug --no-pub \
  --dart-define=API_BASE_URL=http://127.0.0.1:5098 \
  --dart-define=GOOGLE_MAPS_API_KEY=$MAPS \
  --dart-define=FIREBASE_ANDROID_API_KEY=$FB > "$1" 2>&1
rc=$?
cp "$D/debug-manifest.bak" $M
echo "BUILD_EXIT=$rc" >> "$1"
[ $rc -ne 0 ] && exit $rc

# Re-sign with the upload key.
KP=/c/Users/TS/Downloads/clicks-workspace/clicks-user/android/key.properties
KS=/c/Users/TS/Downloads/clicks-release.jks
export KS_PASS=$(sed -n 's/^storePassword=//p' $KP | tr -d '\r')
export KEY_PASS=$(sed -n 's/^keyPassword=//p' $KP | tr -d '\r')
ALIAS=$(sed -n 's/^keyAlias=//p' $KP | tr -d '\r')
BT=$(ls -d /c/Users/TS/AppData/Local/Android/Sdk/build-tools/* | tail -1)
IN=build/app/outputs/flutter-apk/app-debug.apk
OUT="$D/technician-1.2.12+26-package-sales-test.apk"
"$BT/zipalign.exe" -f -p 4 "$IN" "$D/aligned.apk" >> "$1" 2>&1
"$BT/apksigner.bat" sign --ks "$(cygpath -w $KS)" --ks-key-alias "$ALIAS" --ks-pass env:KS_PASS --key-pass env:KEY_PASS \
  --out "$(cygpath -w "$OUT")" "$(cygpath -w "$D/aligned.apk")" >> "$1" 2>&1
echo "SIGN_EXIT=$?" >> "$1"
rm -f "$D/aligned.apk"
"$BT/apksigner.bat" verify --print-certs "$(cygpath -w "$OUT")" 2>/dev/null | grep "SHA-256 digest" >> "$1"
ls -la "$OUT" >> "$1"
