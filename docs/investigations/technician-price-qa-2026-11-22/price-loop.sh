#!/bin/bash
# price-loop.sh LABEL JITTER_SECONDS(0=still) ATTEMPTS FIRST_TARGET
# Types a new 3-digit price the way a person does (clear, three digits about a
# second apart, Enter) and records what the server ended up with.
ADB="$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe"
E="-s emulator-5554"
LABEL=$1; JIT=$2; N=$3; T0=$4; GAP=${5:-0.7}
price() { curl -s http://localhost:5094/state | grep -m1 '"price"' | tr -dc '0-9.'; }
if [ "$JIT" != "0" ]; then
  ( i=0; while true; do
      if [ $((i % 2)) -eq 0 ]; then "$ADB" $E emu geo fix 51.531 25.28546 >/dev/null; else "$ADB" $E emu geo fix 51.531 25.28540 >/dev/null; fi
      i=$((i+1)); sleep $JIT
    done ) &
  JPID=$!
  sleep 5
fi
ok=0
for n in $(seq 1 $N); do
  target=$((T0 + n))
  d1=${target:0:1}; d2=${target:1:1}; d3=${target:2:1}
  before=$(price)
  "$ADB" $E shell input tap 540 2000; sleep 0.8
  s=$(date +%s.%N)
  "$ADB" $E shell input keyevent 67 67 67 67 67 67
  "$ADB" $E shell input text $d1; sleep $GAP
  "$ADB" $E shell input text $d2; sleep $GAP
  "$ADB" $E shell input text $d3; sleep 0.5
  "$ADB" $E shell input keyevent 66
  e=$(date +%s.%N)
  sleep 2.5
  after=$(price)
  took=$(python -c "print(round($e-$s,1))")
  if [ "$after" == "$target" ]; then res="saved"; ok=$((ok+1)); elif [ "$after" == "$before" ]; then res="NOT CHANGED"; else res="WRONG VALUE"; fi
  echo "$LABEL try $n: wanted $target, was $before, server now $after -> $res (typing took ${took}s)"
done
[ -n "$JPID" ] && kill $JPID 2>/dev/null
echo "$LABEL: $ok of $N price changes saved as typed"
