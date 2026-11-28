#!/bin/bash
# signin.sh PHONE8 PASSWORD : fresh app data, permissions granted, signed in.
ADB="$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe"; E="-s emulator-5554"
"$ADB" $E shell pm clear com.clicks.tech >/dev/null
for p in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION ACCESS_BACKGROUND_LOCATION POST_NOTIFICATIONS; do "$ADB" $E shell pm grant com.clicks.tech android.permission.$p 2>/dev/null; done
"$ADB" $E shell monkey -p com.clicks.tech -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
sleep 9
focus=$("$ADB" $E shell dumpsys window | grep mCurrentFocus)
case "$focus" in *com.clicks.tech*) ;; *) echo "app not in front: $focus"; exit 1;; esac
"$ADB" $E shell input tap 540 2265; sleep 7
"$ADB" $E shell input tap 540 1725; sleep 1
"$ADB" $E shell input text "$1"; "$ADB" $E shell input keyevent 61; sleep 1
"$ADB" $E shell input text "$2"; sleep 1
"$ADB" $E shell input tap 185 1245; sleep 8
echo signed-in-attempt-done
