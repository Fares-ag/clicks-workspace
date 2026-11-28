#!/bin/bash
# build_aab_customer.sh <worktree clicks-user folder> <log>
# The Google Play bundle (.aab) of the customer app from a worktree, built
# with flutter build appbundle in production and signed with the upload key.
# Lends the worktree the signing settings, the Firebase file and the Maps and
# Sentry values from the main folder, and takes them back afterwards.
# No secret value is printed.
#
# Example:
#   bash build_aab_customer.sh \
#     /c/Users/TS/Downloads/clicks-workspace/.claude/worktrees/customer-markets/clicks-user \
#     /c/Users/TS/Downloads/customer-aab.log
W="$1"
LOG="$2"
M=/c/Users/TS/Downloads/clicks-workspace/clicks-user
[ -n "$W" ] && [ -n "$LOG" ] || { echo "usage: build_aab_customer.sh <worktree clicks-user> <log>"; exit 2; }
cd "$W" || exit 1

# Back up the worktree's own local.properties BEFORE touching it, and put it
# back afterwards. (The 25 Nov copy of this script restored from a backup
# made by hand, which is a trap when copied.)
BAK="$(mktemp)"
cp "$W/android/local.properties" "$BAK" || exit 1
HAD_GS=0; [ -f "$W/android/app/google-services.json" ] && HAD_GS=1
HAD_KP=0; [ -f "$W/android/key.properties" ] && HAD_KP=1
cleanup() {
  cp "$BAK" "$W/android/local.properties"; rm -f "$BAK"
  [ "$HAD_GS" = 0 ] && rm -f "$W/android/app/google-services.json"
  [ "$HAD_KP" = 0 ] && rm -f "$W/android/key.properties"
}
trap cleanup EXIT

[ "$HAD_GS" = 1 ] || cp "$M/android/app/google-services.json" "$W/android/app/google-services.json" || exit 1
if [ "$HAD_KP" = 0 ]; then
  grep -v "^storeFile=" "$M/android/key.properties" | tr -d '\r' > "$W/android/key.properties"
  echo "storeFile=C:/Users/TS/Downloads/clicks-workspace/clicks-user/android/clicks-release.jks" >> "$W/android/key.properties"
fi

FB=$(python -I -c "import json;print(json.load(open('android/app/google-services.json'))['client'][0]['api_key'][0]['current_key'])")
MAPS=$(sed -n 's/^GOOGLE_MAPS_API_KEY=//p' "$M/android/local.properties" | tr -d '\r')
DSN=$(sed -n 's/^SENTRY_DSN=//p' "$M/android/local.properties" | tr -d '\r')
[ -n "$FB" ] && [ -n "$MAPS" ] && [ -n "$DSN" ] || { echo "a build value is missing" > "$LOG"; exit 1; }
grep -q "^GOOGLE_MAPS_API_KEY=" "$W/android/local.properties" || { printf '\n'; echo "GOOGLE_MAPS_API_KEY=$MAPS"; } >> "$W/android/local.properties"

export GOOGLE_MAPS_API_KEY="$MAPS"
export GRADLE_OPTS="-Dorg.gradle.jvmargs=-Xmx3g -XX:MaxMetaspaceSize=1g -XX:ReservedCodeCacheSize=256m"
/c/Users/TS/flutter/bin/flutter.bat build appbundle --release --no-pub \
  --dart-define=ENV=production \
  --dart-define=GOOGLE_MAPS_API_KEY=$MAPS \
  --dart-define=FIREBASE_ANDROID_API_KEY=$FB \
  --dart-define=SENTRY_DSN=$DSN > "$LOG" 2>&1
rc=$?
echo "BUILD_EXIT=$rc" >> "$LOG"
ls -la build/app/outputs/bundle/release/app-release.aab >> "$LOG" 2>&1
exit $rc
