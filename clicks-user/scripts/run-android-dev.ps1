# Customer Android debug run - production API + FCM from google-services.json.
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

$props = Join-Path $root "android\local.properties"
$mapsKey = ""
$sentryDsn = ""
if (Test-Path $props) {
  Get-Content $props | ForEach-Object {
    if ($_ -match '^GOOGLE_MAPS_API_KEY=(.+)$') { $mapsKey = $matches[1].Trim() }
    if ($_ -match '^SENTRY_DSN=(.+)$') { $sentryDsn = $matches[1].Trim() }
  }
}

$gs = Join-Path $root "android\app\google-services.json"
if (-not (Test-Path $gs)) {
  throw "android/app/google-services.json missing. Download from Firebase project clicks-customer."
}
$gsJson = Get-Content $gs -Raw | ConvertFrom-Json
$fbKey = $gsJson.client[0].api_key[0].current_key
if (-not $fbKey) { throw "FIREBASE_ANDROID_API_KEY not found in google-services.json" }

$deviceId = $null
try {
  & "C:\Users\TS\flutter\bin\flutter.bat" devices --machine 2>$null | ConvertFrom-Json | ForEach-Object {
    if ($_.platform -eq "android-arm64" -or $_.platform -eq "android-arm") {
      $script:deviceId = $_.id
    }
  }
} catch {}
if (-not $deviceId) {
  $list = (& "C:\Users\TS\flutter\bin\flutter.bat" devices) | Out-String
  if ($list -match 'RFGL61RQK6L') { $deviceId = 'RFGL61RQK6L' }
  elseif ($list -match '\s•\s+(\S+)\s+•\s+android-') { $deviceId = $Matches[1] }
}
if (-not $deviceId) { throw "No Android device connected. Plug in the phone and enable USB debugging." }

$flutterArgs = @(
  "run", "-d", $deviceId,
  "--dart-define=ENV=production",
  "--dart-define=FIREBASE_ANDROID_API_KEY=$fbKey"
)
if ($mapsKey) { $flutterArgs += "--dart-define=GOOGLE_MAPS_API_KEY=$mapsKey" }
if ($sentryDsn) { $flutterArgs += "--dart-define=SENTRY_DSN=$sentryDsn" }

& "C:\Users\TS\flutter\bin\flutter.bat" @flutterArgs