# Building clicks-user

## Production release (store builds)

Use the scripts. They refuse to build when something a store build needs is missing, because a build without it looks fine and is silently broken (no push notifications, no crash reports).

### Android (Google Play)

Place `android/app/google-services.json` from Firebase project **clicks-customer** (package `com.roya.clicks_user`) before any Android build. Without it the Google Services plugin is skipped and FCM never registers a token.

```powershell
cd clicks-user
.\scripts\build-aab-production.ps1 -SentryDsn "https://<key>@<host>/<project>"
```

The script needs:

| What | Where it comes from |
|---|---|
| Upload keystore | `android/key.properties` and `android/clicks-release.jks` (gitignored) |
| Google Maps key | `GOOGLE_MAPS_API_KEY` in `android/local.properties`, or `-MapsKey` |
| Firebase key (push) | `android/app/google-services.json`, downloaded from Firebase project `clicks-customer`, Android app `com.roya.clicks_user` (gitignored) |
| Sentry DSN (crash reports) | `-SentryDsn`, or `$env:SENTRY_DSN`, or `SENTRY_DSN=` in `android/local.properties` |

`-CheckOnly` runs the checks without building. Output: `build/app/outputs/bundle/release/app-release.aab`.

### iOS (App Store), on a Mac

```bash
cd clicks-user
SENTRY_DSN="https://<key>@<host>/<project>" ./scripts/build-ios-production.sh
```

The script needs:

| What | Where it comes from |
|---|---|
| Firebase key (push) | `ios/Runner/GoogleService-Info.plist` (in the repo) |
| Push entitlement | `ios/Runner/Runner.entitlements` (in the repo). The App ID `com.roya.clicksUser` must have the Push Notifications capability, and Firebase needs an APNs key. |
| Google Maps key | `GOOGLE_MAPS_API_KEY` in `ios/Flutter/Secrets.xcconfig` (copy the `.example`) |
| Sentry DSN | `$SENTRY_DSN` |

`--check-only` runs the checks without building. After archiving, open the archive in Xcode Organizer and read the privacy report before uploading.

The iPhone archive embeds the Apple Watch companion (`ios/WatchApp`, bundle `com.roya.clicksUser.watchkitapp`). First archive after adding it:

- In Apple Developer, the App ID `com.roya.clicksUser.watchkitapp` (and `.watchkitapp.widgets` for complications) must exist, with App Group `group.com.roya.clicksUser` on the Watch app, the widget extension, and the iPhone App ID if Xcode asks.
- App Store Connect needs Watch screenshots. SOS from the Watch requires a nearby, signed-in iPhone.
- For local Watch builds, install the **watchOS** simulator runtime in Xcode → Settings → Platforms. Without it, `actool` fails even when compiling for a physical Watch.

### What the dart-defines do

| Define | Without it |
|---|---|
| `ENV=production` | A release build refuses to start. |
| `GOOGLE_MAPS_API_KEY` | Blank map. |
| `FIREBASE_ANDROID_API_KEY` / `FIREBASE_IOS_API_KEY` | Firebase does not start: no push notifications. |
| `SENTRY_DSN` | Crash reporting is off. Leave it out only for local and staging builds. |

### Crash reports (Sentry)

Errors go to Sentry organization `qtree`, project `clicks-customer`. The DSN is on that project's page under Settings, Client Keys, or from `sentry dsn list qtree/clicks-customer`.

Dart errors are readable in Sentry with no extra step. A crash inside native code (the Flutter engine, Maps, Firebase) is only readable if the symbols of that exact build were uploaded. Both scripts do this after a successful build when the Sentry CLI is installed and signed in:

```
sentry auth login     # once per machine; CLI from https://cli.sentry.dev
```

Android uploads the `.so` files from `build/app/intermediates/merged_native_libs/release`, iOS the dSYMs from `build/ios/archive/Runner.xcarchive/dSYMs`. If the CLI is missing or the upload fails, the script says so and the build is still good; run the printed command later from the same build folder. Java stack traces shortened by R8 are not covered (that needs the Sentry Gradle plugin).

Production API: `https://clicks-tech-api-production.up.railway.app`

## Local development (debug / profile)

No `--dart-define` needed — defaults to staging:

```powershell
flutter run
# API: https://stg-tech-api.clicks.qa
# Sentry: disabled (no DSN)
```

Run against production from a debug build:

```powershell
flutter run --dart-define=ENV=production
```

Or use `scripts/run-web-dev.ps1` (Chrome on port 8080, production API).

### Local membership checkout (real plan IDs)

1. Copy `clicks-api/clicks-customer-tech-api/.env.example` → `.env` and set `MONGODB_URI`, `JWT_SECRET`, `LAUNCH_CUSTOMER_MEMBERSHIP=true`.
2. Optional: set `SKIPCASH_*` sandbox keys in the same `.env` to complete payment (see `clicks-api/scripts/qa-skipcash-membership-sandbox.md`).
3. From `clicks-user`:

```powershell
.\scripts\run-web-local-membership.ps1 -SeedDemo
```

This starts the customer-tech API if needed, seeds Basic/Plus plans, opens Chrome on **8081** pointing at `http://127.0.0.1:5001`. Log in with **33333333** / **<password: ask the owner>** after `-SeedDemo`.

Without `-SeedDemo`, run `node clicks-api/scripts/seed-demo-data.js` yourself if the DB has no test customer.
