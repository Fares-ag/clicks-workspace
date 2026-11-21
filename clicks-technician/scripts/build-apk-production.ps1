# Build production technician APK (reads Maps key from android/local.properties).
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

$props = Join-Path $root "android\local.properties"
$mapsKey = ""
Get-Content $props | ForEach-Object {
  if ($_ -match '^GOOGLE_MAPS_API_KEY=(.+)$') { $mapsKey = $matches[1].Trim() }
}
if (-not $mapsKey) { throw "GOOGLE_MAPS_API_KEY missing in android/local.properties" }

# Firebase Android API key: lib/firebase_options.dart reads FIREBASE_ANDROID_API_KEY
# from --dart-define. Without it Firebase.initializeApp() gets an empty apiKey,
# the notification service disables itself and no FCM token is ever registered
# (no background job alerts). Same key as google-services.json "current_key".
$gs = Join-Path $root "android\app\google-services.json"
$fbKey = ""
if (Test-Path $gs) {
  $m = [regex]::Match((Get-Content $gs -Raw), '"current_key"\s*:\s*"([^"]+)"')
  if ($m.Success) { $fbKey = $m.Groups[1].Value.Trim() }
}
if (-not $fbKey) { throw "FIREBASE_ANDROID_API_KEY not found (android/app/google-services.json current_key)" }

# Crash reporting: the app sends nothing unless a Sentry DSN is compiled in.
# $env:SENTRY_DSN, or SENTRY_DSN=... in android/local.properties
# (read it with: sentry dsn list qtree/clicks-technician).
$sentryDsn = $env:SENTRY_DSN
if (-not $sentryDsn) {
  Get-Content $props | ForEach-Object {
    if ($_ -match '^SENTRY_DSN=(.+)$') { $sentryDsn = $matches[1].Trim() }
  }
}
if (-not $sentryDsn) {
  throw "Sentry DSN missing: set `$env:SENTRY_DSN or add SENTRY_DSN=... to android/local.properties. Without it crashes are never reported."
}

& "C:\Users\TS\flutter\bin\flutter.bat" build apk --release `
  --dart-define=ENV=production `
  --dart-define=GOOGLE_MAPS_API_KEY=$mapsKey `
  --dart-define=FIREBASE_ANDROID_API_KEY=$fbKey `
  --dart-define=SENTRY_DSN=$sentryDsn

Write-Host "APK: build/app/outputs/flutter-apk/app-release.apk"
