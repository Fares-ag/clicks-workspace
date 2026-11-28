#!/bin/bash
# build_app.sh user|tech <app dir> <log>
# Debug APK for the phone, API at http://127.0.0.1:5098 (adb reverse).
# Lends the Firebase file and the Maps key from the main folder for the build
# and takes them away again. The customer build is re-signed with the store
# upload key so it installs over the copy on the phone (data kept).
KIND="$1"; W="$2"; LOG="$3"
MAIN=/c/Users/TS/Downloads/clicks-workspace
SRC=$MAIN/clicks-user; [ "$KIND" = tech ] && SRC=$MAIN/clicks-technician
cd "$W" || exit 1

LENT_GS=0
if [ ! -f android/app/google-services.json ]; then
  cp "$SRC/android/app/google-services.json" android/app/google-services.json; LENT_GS=1
fi
cp android/local.properties "$LOG.local.properties.bak"
if ! grep -q "^GOOGLE_MAPS_API_KEY=" android/local.properties; then
  printf '\n%s\n' "$(grep '^GOOGLE_MAPS_API_KEY=' "$SRC/android/local.properties" | tr -d '\r')" >> android/local.properties
fi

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
/c/Users/TS/flutter/bin/flutter.bat build apk --debug --target-platform android-arm64 \
  --dart-define=API_BASE_URL=http://127.0.0.1:5098 \
  --dart-define=GOOGLE_MAPS_API_KEY=$MAPS \
  --dart-define=FIREBASE_ANDROID_API_KEY=$FB > "$LOG" 2>&1
rc=$?
cp "$LOG.manifest.bak" $M
cp "$LOG.local.properties.bak" android/local.properties
[ $LENT_GS = 1 ] && rm -f android/app/google-services.json
echo "BUILD_EXIT=$rc" >> "$LOG"
[ $rc -eq 0 ] || exit $rc
if [ "$KIND" = user ]; then
  KP=$MAIN/clicks-user/android/key.properties
  export KSP=$(sed -n 's/^storePassword=//p' $KP | tr -d '\r'); export KYP=$(sed -n 's/^keyPassword=//p' $KP | tr -d '\r')
  BT=/c/Users/TS/AppData/Local/Android/Sdk/build-tools/36.0.0
  "$BT/apksigner.bat" sign --ks $MAIN/clicks-user/android/clicks-release.jks --ks-key-alias clicks-release \
    --ks-pass env:KSP --key-pass env:KYP --out build/app/outputs/flutter-apk/app-debug-uploadkey.apk \
    build/app/outputs/flutter-apk/app-debug.apk >> "$LOG" 2>&1
  echo "SIGN_EXIT=$?" >> "$LOG"
fi
ls -la build/app/outputs/flutter-apk/ >> "$LOG" 2>&1
