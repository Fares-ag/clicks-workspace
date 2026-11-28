#!/bin/bash
# a.sh tap X Y | text STR | key CODE | shot NAME | swipe X1 Y1 X2 Y2 [ms] | wait S | ui  (chainable)
ADB=/c/Users/TS/AppData/Local/Android/Sdk/platform-tools/adb.exe
P=/c/Users/TS/AppData/Local/Temp/claude/f3ca41ff52421395/cbc69078-3e0e-4530-a5b3-d9b22be082d0/scratchpad/phone2
D=$P/shots
while [ $# -gt 0 ]; do
  case "$1" in
    tap) "$ADB" shell input tap $2 $3; shift 3;;
    text) "$ADB" shell input text "$2"; shift 2;;
    key) "$ADB" shell input keyevent $2; shift 2;;
    swipe) "$ADB" shell input swipe $2 $3 $4 $5 ${6:-300}; shift 6;;
    wait) sleep $2; shift 2;;
    shot) "$ADB" exec-out screencap -p > "$D/$2.png"; python -I -c "from PIL import Image; Image.open(r'$(cygpath -w "$D/$2.png")').convert('RGB').resize((540,1170)).save(r'$(cygpath -w "$D/$2.jpg")',quality=80)"; echo "shot $2"; shift 2;;
    ui) MSYS_NO_PATHCONV=1 "$ADB" shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; MSYS_NO_PATHCONV=1 "$ADB" shell cat /sdcard/ui.xml | python -I "$P/ui.py"; shift;;
    *) echo "unknown $1"; exit 1;;
  esac
done
