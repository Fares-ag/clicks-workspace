# Build the production AAB for Google Play.
#
# Refuses to build unless everything a store build needs is present, because
# a build without them looks fine and is silently broken:
#   - no Firebase key      -> no push notifications
#   - no Sentry DSN        -> crashes are never reported
#   - no upload keystore   -> Play rejects the bundle
#
# Where the values come from:
#   Maps key      -MapsKey, or GOOGLE_MAPS_API_KEY in android/local.properties
#   Firebase key  android/app/google-services.json (download it from Firebase
#                 project "clicks-customer", app com.roya.clicks_user)
#   Sentry DSN    -SentryDsn, or $env:SENTRY_DSN, or SENTRY_DSN in
#                 android/local.properties
#
# -CheckOnly runs the checks and stops before building.
param(
    [string]$MapsKey = "",
    [string]$SentryDsn = "",
    [switch]$CheckOnly
)

$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

$packageName = "com.roya.clicks_user"
$problems = @()

if (-not $env:JAVA_HOME) {
    $jbr = "C:\Program Files\Android\Android Studio\jbr"
    if (Test-Path $jbr) { $env:JAVA_HOME = $jbr }
}

# --- signing ---------------------------------------------------------------
if (-not (Test-Path "android\key.properties")) {
    $problems += "android/key.properties is missing (Play Store upload signing)."
}
if (-not (Test-Path "android\clicks-release.jks")) {
    $problems += "android/clicks-release.jks is missing (the upload keystore)."
}

# --- local.properties (Maps key, optional Sentry DSN) ------------------------
$localProps = @{}
$propsPath = Join-Path $root "android\local.properties"
if (Test-Path $propsPath) {
    Get-Content $propsPath | ForEach-Object {
        if ($_ -match '^\s*([A-Za-z0-9_.]+)\s*=\s*(.+)$') { $localProps[$matches[1]] = $matches[2].Trim() }
    }
}
if (-not $MapsKey) { $MapsKey = $localProps["GOOGLE_MAPS_API_KEY"] }
if (-not $MapsKey) {
    $problems += "Google Maps key is missing: set GOOGLE_MAPS_API_KEY in android/local.properties or pass -MapsKey."
}

# --- Firebase (push notifications) -----------------------------------------
$firebaseKey = ""
$gsPath = Join-Path $root "android\app\google-services.json"
if (-not (Test-Path $gsPath)) {
    $problems += "android/app/google-services.json is missing. Download it from the Firebase console (project clicks-customer, Android app $packageName). Without it the app cannot receive push notifications."
} else {
    try {
        $gs = Get-Content $gsPath -Raw | ConvertFrom-Json
        $client = $gs.client | Where-Object { $_.client_info.android_client_info.package_name -eq $packageName } | Select-Object -First 1
        if (-not $client) {
            $problems += "google-services.json has no Android app $packageName. It is from the wrong Firebase app."
        } else {
            $firebaseKey = ($client.api_key | Select-Object -First 1).current_key
            $appId = $client.client_info.mobilesdk_app_id
            $optionsFile = Get-Content (Join-Path $root "lib\firebase_options.dart") -Raw
            if ($appId -and ($optionsFile -notmatch [regex]::Escape($appId))) {
                $problems += "google-services.json app id ($appId) does not match lib/firebase_options.dart. Update firebase_options.dart or download the right file."
            }
        }
        if (-not $firebaseKey -or $firebaseKey -like "YOUR_*") {
            $problems += "google-services.json has no real API key (it looks like the example file)."
        }
    } catch {
        $problems += "google-services.json could not be read as JSON: $($_.Exception.Message)"
    }
}

# --- Sentry (crash reporting) ----------------------------------------------
if (-not $SentryDsn) { $SentryDsn = $env:SENTRY_DSN }
if (-not $SentryDsn) { $SentryDsn = $localProps["SENTRY_DSN"] }
if (-not $SentryDsn) {
    $problems += "Sentry DSN is missing: pass -SentryDsn, set `$env:SENTRY_DSN, or add SENTRY_DSN=... to android/local.properties. Without it crashes in the store build are never reported."
} elseif ($SentryDsn -notmatch '^https://[^@]+@[^/]+/\d+$') {
    $problems += "Sentry DSN does not look like a DSN (https://<key>@<host>/<project id>)."
}

if ($problems.Count -gt 0) {
    Write-Host ""
    Write-Host "Not building. Fix these first:" -ForegroundColor Red
    $problems | ForEach-Object { Write-Host "  - $_" -ForegroundColor Red }
    Write-Host ""
    exit 1
}

Write-Host "Checks passed: signing, Maps key, Firebase key, Sentry DSN."
if ($CheckOnly) { exit 0 }

& "C:\Users\TS\flutter\bin\flutter.bat" build appbundle --release `
    --dart-define=ENV=production `
    --dart-define=GOOGLE_MAPS_API_KEY=$MapsKey `
    --dart-define=FIREBASE_ANDROID_API_KEY=$firebaseKey `
    --dart-define=SENTRY_DSN=$SentryDsn
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "AAB: build/app/outputs/bundle/release/app-release.aab"
