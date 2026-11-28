#!/bin/bash
# tiny emulator driver: a.sh shot NAME | tap X Y | text T | key K | swipe | geo LNG LAT | state
ADB="$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe"
D="$(dirname "$0")"
W="$(cygpath -w "$D")"
case "$1" in
  shot)
    "$ADB" -s emulator-5554 exec-out screencap -p > "$D/$2-full.png"
    python "$W\\shrink.py" "$W\\$2-full.png" "$W\\$2.png"
    ;;
  tap) "$ADB" -s emulator-5554 shell input tap $2 $3 ;;
  text) "$ADB" -s emulator-5554 shell input text "$2" ;;
  key) "$ADB" -s emulator-5554 shell input keyevent $2 ;;
  swipe) "$ADB" -s emulator-5554 shell input swipe $2 $3 $4 $5 ${6:-300} ;;
  geo) "$ADB" -s emulator-5554 emu geo fix $2 $3 >/dev/null ;;
  state) curl -s http://localhost:5094/state ;;
esac
