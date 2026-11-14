# Sets GIT_SHA on a Railway service so Sentry labels every error with the code
# that is about to be deployed. Run it right before `railway up` (the deploy
# scripts in this folder do). The variable is saved without starting a deploy
# of its own; the `railway up` that follows picks it up.
#
#   .\ops\set-release-label.ps1 -Service clicks-tech-api
#
# Without this the label stays at whatever the last GitHub Actions deploy set,
# and Sentry blames new errors on an old release.

param(
  [Parameter(Mandatory = $true)][string]$Service
)

$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent

$sha = (git -C $root rev-parse HEAD).Trim()
if (-not $sha) { throw "Could not read the current commit." }

# Production is often deployed from a working tree with uncommitted changes.
# Say so in the label instead of claiming the commit alone.
git -C $root diff --quiet HEAD -- .
$label = if ($LASTEXITCODE -ne 0) {
  "$sha-dirty-$((Get-Date).ToUniversalTime().ToString('yyyyMMddHHmm'))"
} else {
  $sha
}

railway variable set "GIT_SHA=$label" --service $Service --skip-deploys | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Could not set GIT_SHA on $Service." }
Write-Host "Release label for ${Service}: $label"
