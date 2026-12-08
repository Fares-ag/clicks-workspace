#!/bin/bash
# Phone helpers for the package sales run. Only the owner's phone R5GYC3YKVSH.
#   p.sh shot NAME      screenshot to shots/NAME.png
#   p.sh ui             visible texts and their bounds (uiautomator)
#   p.sh tap X Y | type TEXT | key CODE | swipe X1 Y1 X2 Y2 | back
ADB=/c/Users/TS/AppData/Local/Android/Sdk/platform-tools/adb.exe
export ANDROID_SERIAL=R5GYC3YKVSH
D=/c/Users/TS/Downloads/clicks-workspace/docs/investigations/package-sales-phone-2026-12-06
cmd=$1; shift
case "$cmd" in
  shot) "$ADB" exec-out screencap -p > "$D/shots/$1.png"; echo "$D/shots/$1.png" ;;
  ui) "$ADB" shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; "$ADB" exec-out cat /sdcard/ui.xml | python -I /c/Users/TS/Downloads/clicks-workspace/docs/investigations/phone-test-2026-11-22/ui.py ;;
  tap) "$ADB" shell input tap "$1" "$2" ;;
  type) "$ADB" shell input text "$1" ;;
  key) "$ADB" shell input keyevent "$1" ;;
  swipe) "$ADB" shell input swipe "$1" "$2" "$3" "$4" "${5:-300}" ;;
  back) "$ADB" shell input keyevent KEYCODE_BACK ;;
  *) "$ADB" "$cmd" "$@" ;;
esac
