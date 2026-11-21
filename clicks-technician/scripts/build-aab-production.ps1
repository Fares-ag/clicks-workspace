# Build production AAB for Google Play (reads Maps key from android/local.properties).
param(
    [string]$MapsKey = "",
    [string]$SentryDsn = ""
)

$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

if (-not $env:JAVA_HOME) {
    $jbr = "C:\Program Files\Android\Android Studio\jbr"
    if (Test-Path $jbr) { $env:JAVA_HOME = $jbr }
}

# Release signing must be configured BEFORE the build. key.properties is gitignored,
# so it does not survive a fresh clone; without it the release build produces an
# unsignable/debug-signed AAB in the exact directory the Play upload reads from.
if (-not (Test-Path "android\key.properties")) {
    throw "android/key.properties missing - required for Play Store signing"
}
$storeFile = ""
Get-Content "android\key.properties" | ForEach-Object {
    if ($_ -match '^storeFile=(.+)$') { $storeFile = $matches[1].Trim() }
}
if (-not $storeFile) { throw "storeFile missing from android/key.properties" }
# gradle resolves storeFile relative to android/app (see app/build.gradle.kts).
$storePath = if ([System.IO.Path]::IsPathRooted($storeFile)) {
    $storeFile
} else {
    Join-Path $root "android\app\$storeFile"
}
if (-not (Test-Path $storePath)) {
    throw "Keystore not found at $storePath (storeFile in android/key.properties)"
}

if (-not $MapsKey) {
    $props = Join-Path $root "android\local.properties"
    Get-Content $props | ForEach-Object {
        if ($_ -match '^GOOGLE_MAPS_API_KEY=(.+)$') { $MapsKey = $matches[1].Trim() }
    }
}
if (-not $MapsKey) { throw "GOOGLE_MAPS_API_KEY missing in android/local.properties" }

# Firebase Android API key: lib/firebase_options.dart reads FIREBASE_ANDROID_API_KEY
# from --dart-define. Without it Firebase.initializeApp() gets an empty apiKey,
# the notification service disables itself and no FCM token is ever registered
# (no background job alerts). Same key as google-services.json "current_key".
# The APK script always passed it; this one did not.
$gs = Join-Path $root "android\app\google-services.json"
$fbKey = ""
if (Test-Path $gs) {
    $m = [regex]::Match((Get-Content $gs -Raw), '"current_key"\s*:\s*"([^"]+)"')
    if ($m.Success) { $fbKey = $m.Groups[1].Value.Trim() }
}
if (-not $fbKey) { throw "FIREBASE_ANDROID_API_KEY not found (android/app/google-services.json current_key)" }

# Crash reporting: the app sends nothing unless a Sentry DSN is compiled in.
# -SentryDsn, or $env:SENTRY_DSN, or SENTRY_DSN=... in android/local.properties
# (read it with: sentry dsn list qtree/clicks-technician).
if (-not $SentryDsn) { $SentryDsn = $env:SENTRY_DSN }
if (-not $SentryDsn) {
    Get-Content (Join-Path $root "android\local.properties") | ForEach-Object {
        if ($_ -match '^SENTRY_DSN=(.+)$') { $SentryDsn = $matches[1].Trim() }
    }
}
if (-not $SentryDsn) {
    throw "Sentry DSN missing: pass -SentryDsn, set `$env:SENTRY_DSN, or add SENTRY_DSN=... to android/local.properties. Without it crashes in the store build are never reported."
}

& "C:\Users\TS\flutter\bin\flutter.bat" build appbundle --release `
    --dart-define=ENV=production `
    --dart-define=GOOGLE_MAPS_API_KEY=$MapsKey `
    --dart-define=FIREBASE_ANDROID_API_KEY=$fbKey `
    --dart-define=SENTRY_DSN=$SentryDsn

Write-Host "AAB: build/app/outputs/bundle/release/app-release.aab"
