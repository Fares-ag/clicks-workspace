#!/bin/sh
# Helpers for the dispatch app emulator run.
ADB="$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe"
# Only the emulator: the owner's phone may be plugged in too.
export ANDROID_SERIAL=emulator-5554
D="c:/Users/TS/Downloads/clicks-workspace/docs/investigations/dispatch-app-2026-12-05"
shot() { "$ADB" exec-out screencap -p > "$D/shots/$1.png"; echo "$D/shots/$1.png"; }
tap() { "$ADB" shell input tap "$1" "$2"; }
type_() { "$ADB" shell input text "$1"; }
