#!/bin/bash
ADB=/c/Users/TS/AppData/Local/Android/Sdk/platform-tools/adb.exe
echo "  $(date +%T) wake=$($ADB shell dumpsys power | grep -m1 -o 'mWakefulness=[A-Za-z]*' | cut -d= -f2) sounds=$($ADB shell dumpsys audio | grep -E 'AudioPlaybackConfiguration' | grep -c 'state:started') alerts=[$($ADB shell dumpsys notification --noredact | grep -E '^ +NotificationRecord\(' | grep 'com.clicks.tech' | grep -v 'geolocator\|Aggregate' | sed -E 's/.*id=([-0-9]+) tag=([^ ]+) .*channel=([a-z_0-9]+).*/\1:\2:\3/' | tr '\n' ' ')]"
