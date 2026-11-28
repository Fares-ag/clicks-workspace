#!/bin/bash
# e.sh tap X Y | text STR | key CODE | shot NAME | swipe X1 Y1 X2 Y2 [ms] | wait S | ui | geo LAT LNG | state | ctl PATH
# Chainable. Always the emulator, never the owner's phone.
ADB="$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe"
E="-s emulator-5554"
P="$(cd "$(dirname "$0")" && pwd)"
D="$P/shots"
mkdir -p "$D"
while [ $# -gt 0 ]; do
  case "$1" in
    tap) "$ADB" $E shell input tap $2 $3; shift 3;;
    text) "$ADB" $E shell input text "$2"; shift 2;;
    key) "$ADB" $E shell input keyevent $2; shift 2;;
    swipe) "$ADB" $E shell input swipe $2 $3 $4 $5 ${6:-300}; shift 6;;
    wait) timeout $(( $2 + 2 )) ping -n $(( $2 + 1 )) 127.0.0.1 >/dev/null; shift 2;;
    shot) "$ADB" $E exec-out screencap -p > "$D/$2.png"; python -I -c "from PIL import Image; Image.open(r'$(cygpath -w "$D/$2.png")').convert('RGB').resize((540,1200)).save(r'$(cygpath -w "$D/$2.jpg")',quality=80)"; echo "shot $D/$2.jpg"; shift 2;;
    ui) MSYS_NO_PATHCONV=1 "$ADB" $E shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; MSYS_NO_PATHCONV=1 "$ADB" $E shell cat /sdcard/ui.xml | python -I "$P/ui.py"; shift;;
    tapt) MSYS_NO_PATHCONV=1 "$ADB" $E shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; xy=$(MSYS_NO_PATHCONV=1 "$ADB" $E shell cat /sdcard/ui.xml | python -I "$P/find.py" "$2"); if [ -n "$xy" ]; then "$ADB" $E shell input tap $xy; echo "tapped [$2] at $xy"; else echo "NOT FOUND [$2]"; fi; shift 2;;
    geo) "$ADB" $E emu geo fix $3 $2 >/dev/null; echo "geo $2,$3"; shift 3;;
    state) curl -s -m 8 "http://127.0.0.1:5094/state?rows=${STATE_ROWS:-6}"; echo; shift;;
    ctl) curl -s -m 20 "http://127.0.0.1:5094$2"; echo; shift 2;;
    *) echo "unknown $1"; exit 1;;
  esac
done
