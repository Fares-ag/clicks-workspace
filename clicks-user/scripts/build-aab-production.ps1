# Build production AAB for Google Play (reads Maps key from android/local.properties).
param(
    [string]$MapsKey = ""
)

$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

if (-not $env:JAVA_HOME) {
    $jbr = "C:\Program Files\Android\Android Studio\jbr"
    if (Test-Path $jbr) { $env:JAVA_HOME = $jbr }
}

if (-not (Test-Path "android\key.properties")) {
    throw "android/key.properties missing - required for Play Store signing"
}
if (-not (Test-Path "android\clicks-release.jks")) {
    throw "android/clicks-release.jks missing"
}

$props = Join-Path $root "android\local.properties"
if (-not $MapsKey -and (Test-Path $props)) {
    Get-Content $props | ForEach-Object {
        if ($_ -match '^GOOGLE_MAPS_API_KEY=(.+)$') { $MapsKey = $matches[1].Trim() }
    }
}
if (-not $MapsKey) { throw "GOOGLE_MAPS_API_KEY missing in android/local.properties" }

# Firebase Android API key: without this, Firebase.initializeApp gets an empty
# apiKey and no FCM token is registered (dead push). Same key as
# android/app/google-services.json "current_key".
$gs = Join-Path $root "android\app\google-services.json"
$fbKey = ""
if (Test-Path $gs) {
    $m = [regex]::Match((Get-Content $gs -Raw), '"current_key"\s*:\s*"([^"]+)"')
    if ($m.Success) { $fbKey = $m.Groups[1].Value.Trim() }
}
if (-not $fbKey) { throw "FIREBASE_ANDROID_API_KEY not found (android/app/google-services.json current_key)" }

$sentryDsn = ""
if (Test-Path $props) {
    Get-Content $props | ForEach-Object {
        if ($_ -match '^SENTRY_DSN=(.+)$') { $sentryDsn = $matches[1].Trim() }
    }
}

$defines = @(
    "--dart-define=ENV=production",
    "--dart-define=GOOGLE_MAPS_API_KEY=$MapsKey",
    "--dart-define=FIREBASE_ANDROID_API_KEY=$fbKey"
)
if ($sentryDsn) { $defines += "--dart-define=SENTRY_DSN=$sentryDsn" }

& "C:\Users\TS\flutter\bin\flutter.bat" build appbundle --release @defines

Write-Host "AAB: build/app/outputs/bundle/release/app-release.aab"
