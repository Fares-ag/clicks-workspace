#!/usr/bin/env bash
# Build the production iOS archive (IPA) for App Store Connect. Run on a Mac.
#
# Refuses to build unless everything a store build needs is present, because
# a build without them looks fine and is silently broken:
#   - no Firebase key     -> no push notifications
#   - no push entitlement -> no push notifications
#   - no Sentry DSN       -> crashes are never reported
#   - no Maps key         -> blank map
#
# Where the values come from:
#   Firebase key  ios/Runner/GoogleService-Info.plist (API_KEY)
#   Maps key      GOOGLE_MAPS_API_KEY in ios/Flutter/Secrets.xcconfig
#   Sentry DSN    $SENTRY_DSN
#
# Usage:  SENTRY_DSN=https://...  ./scripts/build-ios-production.sh [--check-only]
set -euo pipefail

cd "$(dirname "$0")/.."

BUNDLE_ID="com.roya.clicksUser"
PLIST="ios/Runner/GoogleService-Info.plist"
ENTITLEMENTS="ios/Runner/Runner.entitlements"
SECRETS="ios/Flutter/Secrets.xcconfig"
CHECK_ONLY=0
[ "${1:-}" = "--check-only" ] && CHECK_ONLY=1

problems=()

if [ "$(uname)" != "Darwin" ]; then
  problems+=("iOS builds need a Mac with Xcode.")
fi

plist_value() {
  /usr/libexec/PlistBuddy -c "Print :$2" "$1" 2>/dev/null || true
}

# --- Firebase (push notifications) ------------------------------------------
FIREBASE_KEY=""
if [ ! -f "$PLIST" ]; then
  problems+=("$PLIST is missing. Download it from the Firebase console (project clicks-customer, iOS app $BUNDLE_ID).")
elif [ -x /usr/libexec/PlistBuddy ]; then
  FIREBASE_KEY="$(plist_value "$PLIST" API_KEY)"
  plist_bundle="$(plist_value "$PLIST" BUNDLE_ID)"
  plist_app_id="$(plist_value "$PLIST" GOOGLE_APP_ID)"
  [ -z "$FIREBASE_KEY" ] && problems+=("$PLIST has no API_KEY.")
  [ "$plist_bundle" != "$BUNDLE_ID" ] && problems+=("$PLIST is for bundle '$plist_bundle', not $BUNDLE_ID.")
  if [ -n "$plist_app_id" ] && ! grep -q "$plist_app_id" lib/firebase_options.dart; then
    problems+=("$PLIST app id ($plist_app_id) does not match lib/firebase_options.dart.")
  fi
fi

# --- push entitlement --------------------------------------------------------
if [ ! -f "$ENTITLEMENTS" ] || ! grep -q "aps-environment" "$ENTITLEMENTS"; then
  problems+=("$ENTITLEMENTS has no aps-environment: the app could not receive push notifications.")
fi
if ! grep -q "APS_ENVIRONMENT = production" ios/Runner.xcodeproj/project.pbxproj; then
  problems+=("Release/Profile APS_ENVIRONMENT is not production. TestFlight and the App Store will not deliver iPhone pushes.")
fi
if ! grep -q "CODE_SIGN_ENTITLEMENTS = Runner/Runner.entitlements" ios/Runner.xcodeproj/project.pbxproj; then
  problems+=("The Xcode project does not point at Runner.entitlements.")
fi

# --- Maps key ----------------------------------------------------------------
MAPS_KEY=""
if [ -f "$SECRETS" ]; then
  MAPS_KEY="$(sed -n 's/^GOOGLE_MAPS_API_KEY[[:space:]]*=[[:space:]]*//p' "$SECRETS" | head -n 1 | tr -d '[:space:]')"
fi
if [ -z "$MAPS_KEY" ]; then
  problems+=("Google Maps key is missing: copy ios/Flutter/Secrets.xcconfig.example to Secrets.xcconfig and set GOOGLE_MAPS_API_KEY.")
fi

# --- Sentry (crash reporting) ------------------------------------------------
SENTRY_DSN="${SENTRY_DSN:-}"
if [ -z "$SENTRY_DSN" ]; then
  problems+=("SENTRY_DSN is not set. Without it crashes in the store build are never reported.")
elif ! [[ "$SENTRY_DSN" =~ ^https://[^@]+@[^/]+/[0-9]+$ ]]; then
  problems+=("SENTRY_DSN does not look like a DSN (https://<key>@<host>/<project id>).")
fi

if [ "${#problems[@]}" -gt 0 ]; then
  echo
  echo "Not building. Fix these first:"
  for p in "${problems[@]}"; do echo "  - $p"; done
  echo
  exit 1
fi

echo "Checks passed: Firebase key, push entitlement, Maps key, Sentry DSN."
[ "$CHECK_ONLY" = "1" ] && exit 0

flutter pub get
(cd ios && pod install)

flutter build ipa --release \
  --dart-define=ENV=production \
  --dart-define=GOOGLE_MAPS_API_KEY="$MAPS_KEY" \
  --dart-define=FIREBASE_IOS_API_KEY="$FIREBASE_KEY" \
  --dart-define=SENTRY_DSN="$SENTRY_DSN"

echo "IPA: build/ios/ipa/"
echo "Before uploading: open the archive in Xcode Organizer and read the privacy report."

# --- Native crash symbols (never blocks the build) ---------------------------
# Dart errors are readable in Sentry as they are. A native crash shows only
# memory addresses unless the dSYMs of this exact archive are uploaded. Needs
# the Sentry CLI, signed in once with `sentry auth login` (https://cli.sentry.dev).
DSYMS="build/ios/archive/Runner.xcarchive/dSYMs"
if ! command -v sentry >/dev/null 2>&1; then
  echo "Native crash symbols NOT uploaded: the Sentry CLI is not installed. The IPA is fine."
elif [ ! -d "$DSYMS" ]; then
  echo "Native crash symbols NOT uploaded: $DSYMS was not found. The IPA is fine."
elif SENTRY_ORG="${SENTRY_ORG:-qtree}" SENTRY_PROJECT="${SENTRY_PROJECT:-clicks-customer}" sentry debug-files upload --type dsym "$DSYMS"; then
  echo "Native crash symbols uploaded to Sentry."
else
  echo "Native crash symbols NOT uploaded (the IPA is fine). Run 'sentry auth login', then: sentry debug-files upload --type dsym \"$DSYMS\""
fi
